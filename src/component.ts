import {
  defineComponent,
  h,
  ref,
  shallowRef,
  computed,
  watch,
  onErrorCaptured,
  onMounted,
  onUnmounted,
  resolveDynamicComponent,
  type Component,
  type PropType,
  type VNode
} from "vue";
import { isObject, isString, warn, log, error, createCache, handleComponentError, isAsyncComponent, isFunction, getComponentKey, getComponentName, t } from "./utils";
import { getRuntime, getInstanceObserver, notifyInstance, type EwInstanceEvent, type EwInstanceInfo } from './runtime'
import type { 
  EwVueComponentProps, 
  ComponentType,
  Plugin,
  PluginContext
} from './types'

// 检查是否支持 WeakRef 来优化内存管理
export const supportsWeakRef = typeof (globalThis as any).WeakRef !== 'undefined'

// 组件实例序号，用于区分性能标记，避免多实例互相覆盖
let instanceSeed = 0

export default defineComponent({
  name: "EwVueComponent",
  props: {
    is: {
      type: [String, Object, Function] as PropType<ComponentType>,
      required: true,
      validator: (value) => {
        if (!value) {
          warn('Component cannot be empty!');
          return false
        }
        return true
      }
    },
    loading: {
      type: [String, Object, Function] as PropType<ComponentType>,
      default: null
    },
    fallback: {
      type: [String, Object, Function] as PropType<ComponentType>,
      default: null
    },
    errorComponent: {
      type: [String, Object, Function] as PropType<ComponentType>,
      default: null
    },
    delay: {
      type: Number,
      default: 0
    },
    timeout: {
      type: Number,
      default: 0
    },
    retry: {
      type: Number,
      default: 3
    },
    retryDelay: {
      type: [Number, Function] as PropType<number | ((attempt: number) => number)>,
      default: 1000
    },
    cache: {
      type: Boolean,
      default: false
    },
    cacheKey: {
      type: String,
      default: ''
    },
    cacheTtl: {
      type: Number,
      default: 300000 // 5分钟
    },
    plugins: {
      type: Array as () => Plugin[],
      default: () => []
    },
    onErrorReport: {
      type: Function as PropType<(error: Error, info: any) => void>,
      default: null
    }
  },
  emits: {
    error: (_err: Error) => true,
    load: (_component: ComponentType) => true,
    loaded: (_component: Component) => true,
    retry: (_attempt: number) => true
  },
  setup(props: EwVueComponentProps, { emit, slots, attrs, expose }) {
    const instanceId = `ew-${++instanceSeed}`

    const currentComponent = shallowRef<Component | string | null>(null)
    const isLoading = ref(false)
    const errorState = shallowRef<Error | null>(null)
    const retryCount = ref(0)

    let loadToken = 0
    let retryTimer: ReturnType<typeof setTimeout> | null = null
    let delayTimer: ReturnType<typeof setTimeout> | null = null
    let unmounted = false
    let lastLoadTime: number | null = null
    let cacheHits = 0

    // 本地缓存（实例卸载时销毁）
    let localCache = createCache({
      maxSize: 50,
      ttl: props.cacheTtl
    })

    // 插件上下文
    const pluginContext: PluginContext = {
      component: null,
      data: {},
      utils: {
        warn,
        log
      }
    }

    // 把当前状态同步给 devtools（未启用时 runtime 中的 observer 为空，直接返回）
    const snapshot = (): EwInstanceInfo => ({
      id: instanceId,
      name: getComponentName(props.is),
      status: errorState.value ? 'error' : isLoading.value ? 'loading' : 'ok',
      loadTime: lastLoadTime,
      retries: retryCount.value,
      cacheHits,
      error: errorState.value ? errorState.value.message : null,
      reload: () => { void runLoad(props.is) }
    })

    const emitInstance = (event: EwInstanceEvent = 'update') => {
      // 未启用 devtools 时完全跳过快照构建
      if (!getInstanceObserver()) return
      notifyInstance(event, snapshot())
    }

    // 合并全局插件与组件级插件，同名时组件级优先，priority 大的先执行
    const activePlugins = computed<Plugin[]>(() => {
      const merged = new Map<string, Plugin>()
      const manager = getRuntime().plugins
      if (manager) {
        for (const name of manager.list()) {
          const plugin = manager.get(name)
          if (plugin) merged.set(name, plugin)
        }
      }
      for (const plugin of props.plugins || []) {
        if (plugin) merged.set(plugin.name, plugin)
      }
      return Array.from(merged.values())
        .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0))
    })

    // 执行插件钩子，context 只追加一次，与插件签名保持一致
    const callPlugins = (hook: 'beforeRender' | 'afterRender' | 'onError', ...args: any[]) => {
      for (const plugin of activePlugins.value) {
        const hookFn = plugin[hook]
        if (!hookFn) continue
        try {
          (hookFn as (...args: any[]) => void)(...args, pluginContext)
        } catch (err) {
          warn(`插件 ${plugin.name} 的 ${hook} 钩子执行失败:`, err)
        }
      }
    }

    const clearRetryTimer = () => {
      if (retryTimer) {
        clearTimeout(retryTimer)
        retryTimer = null
      }
    }

    const clearDelayTimer = () => {
      if (delayTimer) {
        clearTimeout(delayTimer)
        delayTimer = null
      }
    }

    // 带默认值的配置，避免可选 prop 的 undefined 分支
    const retryLimit = () => props.retry ?? 3
    const timeoutLimit = () => props.timeout ?? 0
    const delayBeforeLoading = () => props.delay ?? 0

    const resolveCacheKey = (component: ComponentType) =>
      props.cacheKey || getComponentKey(component)

    const retryDelayOf = (attempt: number) => {
      const base = typeof props.retryDelay === 'function'
        ? props.retryDelay(attempt)
        : (props.retryDelay ?? 1000)
      return Math.min(Math.max(base, 0) * Math.pow(2, Math.max(attempt - 1, 0)), 10000)
    }

    // 失败处理：统一错误态、插件钩子、事件、上报与重试调度
    const handleFailure = (err: unknown, component: ComponentType) => {
      if (unmounted) return

      const errorObj = err instanceof Error ? err : new Error(String(err))
      errorState.value = errorObj
      retryCount.value += 1
      isLoading.value = false
      clearDelayTimer()

      callPlugins('onError', errorObj)

      const componentError = handleComponentError(errorObj, component, {
        reportToServer: false,
        showUserMessage: true,
        retryCount: retryCount.value,
        maxRetries: retryLimit(),
        onReport: props.onErrorReport || undefined
      })

      emit('error', componentError)
      emitInstance()

      if (retryCount.value >= retryLimit()) return

      const delay = retryDelayOf(retryCount.value)
      log(`自动重试加载组件 (${retryCount.value}/${retryLimit()})`)
      emit('retry', retryCount.value)

      clearRetryTimer()
      retryTimer = setTimeout(() => {
        retryTimer = null
        if (unmounted) return
        runLoad(component)
      }, delay)
    }

    // 成功提交：清错误态、写缓存、执行 afterRender
    const commitComponent = (component: ComponentType, resolved: Component | string, cacheKey: string) => {
      const duration = getRuntime().performance?.end(`load-${instanceId}-${cacheKey}`) ?? 0
      lastLoadTime = duration > 0 ? duration : null

      if (props.cache) {
        localCache.set(cacheKey, resolved)
        getRuntime().cache?.set(cacheKey, resolved)
      }

      currentComponent.value = resolved
      errorState.value = null
      retryCount.value = 0
      isLoading.value = false
      clearDelayTimer()

      callPlugins('afterRender', resolved, attrs)
      emit('loaded', resolved as Component)
      emitInstance()
    }

    // 同步组件解析
    const loadComponentSync = (component: ComponentType, cacheKey: string) => {
      if (isString(component)) {
        // 字符串交给 Vue 解析（原生标签或已注册组件），与 <component :is> 行为一致
        commitComponent(component, component, cacheKey)
        return
      }

      if (isObject(component)) {
        const candidate = component as any
        const valid = isFunction(candidate.render) ||
          isFunction(candidate.setup) ||
          isString(candidate.template) ||
          isFunction(candidate.__asyncLoader)
        if (!valid) {
          throw new Error('无效的组件类型')
        }
        commitComponent(component, candidate, cacheKey)
        return
      }

      if (isFunction(component)) {
        commitComponent(component, component as Component, cacheKey)
        return
      }

      throw new Error('无效的组件类型')
    }

    // 异步组件解析
    const loadComponentAsync = async (component: ComponentType, cacheKey: string, token: number) => {
      const loader = isFunction(component)
        ? component as () => Promise<Component>
        : (component as any).__asyncLoader as () => Promise<Component>

      const baseTask: Promise<Component> = loader()
      const timeout = timeoutLimit()
      let task: Promise<Component> = baseTask
      if (timeout > 0) {
        task = new Promise<Component>((resolve, reject) => {
          const timer = setTimeout(
            () => reject(new Error(`组件加载超时(${timeout}ms)`)),
            timeout
          )
          baseTask.then(
            (value) => { clearTimeout(timer); resolve(value) },
            (err) => { clearTimeout(timer); reject(err) }
          )
        })
      }

      const resolved = await task

      // 竞态保护：只有最后一次加载的结果才会被采用
      if (token !== loadToken || unmounted) return

      if (!resolved) {
        throw new Error('无效的组件类型')
      }

      commitComponent(component, resolved as Component, cacheKey)
    }

    // 统一加载入口
    async function runLoad(component: ComponentType) {
      if (!component || unmounted) return

      clearRetryTimer()
      clearDelayTimer()

      const token = ++loadToken
      const cacheKey = resolveCacheKey(component)

      errorState.value = null
      emitInstance()

      // 缓存命中：先清错误态，避免一次失败后永远停留在错误 UI
      if (props.cache) {
        const cached = localCache.get(cacheKey) ?? getRuntime().cache?.get(cacheKey)
        if (cached !== undefined && cached !== null) {
          log(`从缓存加载组件: ${cacheKey}`)
          cacheHits += 1
          currentComponent.value = cached
          isLoading.value = false
          retryCount.value = 0
          callPlugins('afterRender', cached, attrs)
          emitInstance()
          return
        }
      }

      pluginContext.component = component
      callPlugins('beforeRender', component, attrs)

      getRuntime().performance?.start(`load-${instanceId}-${cacheKey}`)
      emit('load', component)

      if (isAsyncComponent(component)) {
        // 立即进入加载态（delay 只影响 UI 展示时机）
        const delay = delayBeforeLoading()
        if (delay > 0) {
          delayTimer = setTimeout(() => {
            delayTimer = null
            if (token === loadToken && !unmounted) {
              isLoading.value = true
              emitInstance()
            }
          }, delay)
        } else {
          isLoading.value = true
          emitInstance()
        }

        try {
          await loadComponentAsync(component, cacheKey, token)
        } catch (err) {
          if (token !== loadToken || unmounted) return
          handleFailure(err, component)
        }
        return
      }

      try {
        loadComponentSync(component, cacheKey)
      } catch (err) {
        handleFailure(err, component)
      }
    }

    // 渲染子组件时的错误捕获（错误边界）
    onErrorCaptured((err) => {
      error('Component error captured:', String(err))
      handleFailure(err, props.is)
      return false // 阻止错误继续向上传播
    })

    // 渲染组件
    const renderComponent = (): VNode | null => {
      // 显示加载状态
      if (isLoading.value) {
        const loadingComponent = props.loading || props.fallback
        if (loadingComponent) {
          return h(loadingComponent, attrs, slots)
        }
        return h('div', { class: 'ew-vue-component-loading' }, t('loading'))
      }

      // 显示错误状态
      if (errorState.value) {
        if (props.errorComponent) {
          return h(props.errorComponent, { 
            error: errorState.value,
            retry: () => runLoad(props.is)
          }, slots)
        }
        // 如果有默认插槽，则回退到默认插槽内容
        if (slots.default) {
          return h('div', { class: 'ew-vue-component-fallback' }, slots.default())
        }
        // 否则显示错误UI
        return h('div', { 
          class: 'ew-vue-component-error',
          onClick: () => runLoad(props.is)
        }, [
          h('div', t('loadError')),
          h('button', { class: 'ew-vue-component-retry-btn' }, t('retry'))
        ])
      }

      // 渲染当前组件
      if (currentComponent.value) {
        // 字符串交给 Vue 解析，兼容原生标签与全局注册组件
        const target = isString(currentComponent.value)
          ? resolveDynamicComponent(currentComponent.value)
          : currentComponent.value

        return h(target as Component, attrs, slots)
      }

      return null
    }

    // 监听组件变化
    watch(() => props.is, async (newComponent) => {
      if (newComponent !== currentComponent.value) {
        await runLoad(newComponent)
      }
    }, { immediate: true })

    // 缓存配置变化时重建本地缓存并重新加载
    watch(() => props.cacheTtl, (ttl) => {
      localCache.destroy()
      localCache = createCache({ maxSize: 50, ttl })
      if (props.is) runLoad(props.is)
    })

    watch([() => props.cache, () => props.cacheKey], () => {
      if (props.is) runLoad(props.is)
    })

    // 生命周期钩子
    onMounted(() => {
      log('EwVueComponent 已挂载')
      emitInstance('register')
    })

    onUnmounted(() => {
      log('EwVueComponent 已卸载')
      emitInstance('unregister')
      unmounted = true
      loadToken++
      clearRetryTimer()
      clearDelayTimer()
      localCache.destroy()
    })

    // 暴露给父组件的方法与状态
    expose({
      reload: () => runLoad(props.is),
      isLoading,
      error: errorState,
      currentComponent
    })

    return () => renderComponent()
  }
});