import type { Component } from 'vue'
import type { 
  ComponentObject, 
  CacheOptions, 
  CacheManager,
  Plugin,
  PluginOptions,
  ComponentOptions,
  AsyncComponentOptions,
  PerformanceOptions,
  PerformanceMonitor,
  PerformanceRecord,
  PluginManager,
  ErrorHandlerOptions
} from './types'

// 环境检测函数 - 类似 Vue 框架的实现方式
// 构建时会通过 Rollup 的 replace 插件注入 __EW_DEV__ 变量
declare const __EW_DEV__: boolean

export const isDevelopment = (): boolean => {
  // 优先使用构建时注入的 __EW_DEV__ 变量
  if (typeof __EW_DEV__ !== 'undefined') {
    return __EW_DEV__
  }
  
  // 降级检测：检查 Vue DevTools 是否存在（仅在浏览器环境）
  if (typeof window !== 'undefined' && (window as any).__VUE_DEVTOOLS_GLOBAL_HOOK__) {
    return true
  }
  
  // 默认返回 false（生产环境）
  return false
}

// 基础工具函数
export const isString = (val: unknown): val is string =>
  typeof val === "string";

export const isObject = (val: unknown): val is object =>
  val !== null && typeof val === "object";

export const isFunction = (val: unknown): val is Function =>
  typeof val === "function";

const BADGE_STYLE = (from: string, to: string) =>
  `background: linear-gradient(45deg, ${from} 0%, ${to} 100%); color: white; padding: 4px 8px; border-radius: 6px; font-weight: 600; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);`

const WARN_BADGE = BADGE_STYLE('#667eea', '#764ba2')
const LOG_BADGE = BADGE_STYLE('#10b981', '#059669')
const ERROR_BADGE = BADGE_STYLE('#ef4444', '#dc2626')

export const warn = <T>(...msg: T[]) => {
  if (!isDevelopment()) return;
  console.warn('%c[EwVueComponent]', WARN_BADGE, ...msg);
};

export const log = <T>(...msg: T[]) => {
  if (!isDevelopment()) return;
  console.log('%c[EwVueComponent]', LOG_BADGE, ...msg);
};

export const error = <T>(...msg: T[]) => {
  if (!isDevelopment()) return;
  console.error('%c[EwVueComponent]', ERROR_BADGE, ...msg);
};

// 组件验证函数
export const isComponent = (value: any): value is Component => {
  if (!value) return false
  if (isString(value)) return true
  if (isFunction(value)) return true
  return isObject(value) && (
    isFunction((value as any).render) ||
    isFunction((value as any).setup) ||
    isString((value as any).template)
  )
}

const STRING_LITERAL_RE = /(['"`])(?:\\.|(?!\1)[^\\])*\1/g
const COMMENT_RE = /\/\*[\s\S]*?\*\/|\/\/[^\n]*/g

/**
 * 去掉源码中的注释与字符串字面量，避免注释/字符串里出现的关键字造成误判
 */
const stripLiterals = (source: string): string =>
  source.replace(COMMENT_RE, '').replace(STRING_LITERAL_RE, '""')

/**
 * 判断是否为异步组件（loader 函数或 defineAsyncComponent 的产物）
 * 注意：这里只做静态判断，真正的异步解析在组件内部完成
 */
export const isAsyncComponent = (value: any): value is (() => Promise<Component>) => {
  if (!value) return false

  // defineAsyncComponent 返回的对象带 __asyncLoader
  if (isObject(value)) {
    return isFunction((value as any).__asyncLoader)
  }

  if (!isFunction(value)) return false
  if (isFunction((value as any).__asyncLoader)) return true
  if (value.constructor && value.constructor.name === 'AsyncFunction') return true

  const source = stripLiterals(value.toString())
  return /\bimport\s*\(/.test(source) || /\bPromise\b/.test(source)
}

export const isComponentObject = (value: any): value is ComponentObject => {
  return isObject(value) &&
    (isFunction((value as any).render) || isFunction((value as any).setup))
}

export const validateComponent = (component: any): component is Component => {
  if (!component) {
    warn('组件不能为 null 或 undefined')
    return false
  }
  
  if (isString(component)) {
    // 验证是否为有效的 HTML 标签名或自定义组件名
    return /^[a-zA-Z][a-zA-Z0-9-]*$/.test(component)
  }
  
  if (isFunction(component)) {
    return true // 函数组件或异步组件
  }
  
  if (isComponentObject(component)) {
    return true
  }
  
  warn('无效的组件类型:', typeof component)
  return false
}

// 组件创建函数
export const createComponent = (options: ComponentOptions): ComponentObject => {
  return {
    name: options.name || 'AnonymousComponent',
    props: options.props,
    render: options.render,
    setup: options.setup
  }
}

const withTimeout = <T>(task: Promise<T>, timeout: number, name = 'component'): Promise<T> => {
  if (!timeout || timeout <= 0) return task
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${name} load timeout after ${timeout}ms`))
    }, timeout)
    task.then(resolve, reject).finally(() => clearTimeout(timer))
  })
}

export const createAsyncComponent = (
  loader: () => Promise<Component>,
  options: AsyncComponentOptions = {}
): (() => Promise<Component>) => {
  return async () => {
    try {
      if (options.delay) {
        await new Promise(resolve => setTimeout(resolve, options.delay))
      }
      
      const component = await withTimeout(loader(), options.timeout || 0)
      return component
    } catch (error) {
      if (options.onError) {
        options.onError(error as Error)
      }
      throw error
    }
  }
}

/**
 * 为组件生成稳定的缓存 key。
 * 对象/函数组件用 WeakMap 分配唯一 id，避免 JSON.stringify 造成的 key 冲突与循环引用报错。
 */
let componentUid = 0
const componentIdMap = new WeakMap<object, string>()

export const getComponentKey = (component: any): string => {
  if (isString(component)) return `str:${component}`
  if (isObject(component) || isFunction(component)) {
    const target = component as object
    let id = componentIdMap.get(target)
    if (!id) {
      id = `obj:${++componentUid}`
      componentIdMap.set(target, id)
    }
    return id
  }
  return `val:${String(component)}`
}

// 缓存管理器（惰性清理，不创建任何定时器）
export const createCache = (options: CacheOptions = {}): CacheManager => {
  const store = new Map<string, { value: any; timestamp: number; accessCount: number; lastAccess: number }>()
  const { maxSize = 100, ttl = 300000, onEvict } = options

  const isExpired = (item: { timestamp: number }) =>
    ttl > 0 && Date.now() - item.timestamp > ttl

  const remove = (key: string) => {
    const item = store.get(key)
    if (!item) return false
    store.delete(key)
    if (onEvict) onEvict(key, item.value)
    return true
  }

  // 惰性清理：只在读写时检查过期项，避免为每个缓存实例维护定时器
  const cleanup = () => {
    if (!ttl) return
    for (const [key, item] of store) {
      if (isExpired(item)) remove(key)
    }
  }

  // LRU 清理：移除最久未访问的项
  const evictLRU = () => {
    if (store.size < maxSize) return

    let lruKey: string | null = null
    let lruAccess = Infinity
    let lruCount = Infinity

    for (const [key, item] of store) {
      if (item.lastAccess < lruAccess ||
          (item.lastAccess === lruAccess && item.accessCount < lruCount)) {
        lruKey = key
        lruAccess = item.lastAccess
        lruCount = item.accessCount
      }
    }

    if (lruKey) remove(lruKey)
  }

  return {
    set(key: string, value: any) {
      cleanup()
      evictLRU()
      store.set(key, {
        value,
        timestamp: Date.now(),
        accessCount: 1,
        lastAccess: Date.now()
      })
    },

    get(key: string) {
      const item = store.get(key)
      if (!item) return undefined

      if (isExpired(item)) {
        remove(key)
        return undefined
      }

      item.accessCount++
      item.lastAccess = Date.now()
      return item.value
    },

    has(key: string) {
      const item = store.get(key)
      if (!item) return false
      if (isExpired(item)) {
        remove(key)
        return false
      }
      return true
    },

    delete(key: string) {
      return remove(key)
    },

    clear() {
      if (onEvict) {
        for (const [key, item] of store) {
          onEvict(key, item.value)
        }
      }
      store.clear()
    },

    destroy() {
      store.clear()
    },

    size() {
      cleanup()
      return store.size
    },

    keys() {
      cleanup()
      return Array.from(store.keys())
    },

    values() {
      cleanup()
      return Array.from(store.values()).map(item => item.value)
    },

    entries() {
      cleanup()
      return Array.from(store.entries()).map(([key, item]) => [key, item.value] as [string, any])
    }
  }
}

// 插件创建函数
export const createPlugin = (options: PluginOptions): Plugin => {
  return {
    name: options.name,
    priority: options.priority ?? 0,
    beforeRender: options.beforeRender,
    afterRender: options.afterRender,
    onError: options.onError,
    install: options.install,
    uninstall: options.uninstall
  }
}

// 插件管理器
export const createPluginManager = (): PluginManager => {
  const plugins = new Map<string, Plugin>()

  return {
    register(name: string, plugin: Plugin) {
      plugins.set(name, plugin)
    },

    get(name: string) {
      return plugins.get(name)
    },

    has(name: string) {
      return plugins.has(name)
    },

    unregister(name: string) {
      return plugins.delete(name)
    },

    create(config: Record<string, any>) {
      return Object.entries(config).map(([name]) => {
        const plugin = plugins.get(name)
        if (!plugin) {
          throw new Error(`Plugin "${name}" not found`)
        }
        return plugin
      })
    },

    list() {
      return Array.from(plugins.keys())
    },

    clear() {
      plugins.clear()
    }
  }
}

// 性能监控器
export const createPerformanceMonitor = (options: PerformanceOptions = {}): PerformanceMonitor => {
  const { enabled = true, threshold = 100, onSlowRender, onError } = options
  const records: PerformanceRecord[] = []
  const startTimes = new Map<string, { time: number; mark: string }>()

  const now = () =>
    typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now()

  return {
    start(name: string) {
      if (!enabled) return

      try {
        if (typeof performance !== 'undefined' && performance.mark) {
          performance.mark(`${name}-start`)
        }
        startTimes.set(name, { time: now(), mark: `${name}-start` })
      } catch (err) {
        if (onError) onError(err as Error)
      }
    },

    end(name: string) {
      if (!enabled) return 0

      try {
        const start = startTimes.get(name)
        if (!start) return 0

        const endTime = now()
        const duration = endTime - start.time
        startTimes.delete(name)

        if (typeof performance !== 'undefined' && performance.mark) {
          performance.mark(`${name}-end`)
          try {
            performance.measure(name, `${name}-start`, `${name}-end`)
          } catch {
            // 标记缺失时忽略，measure 只是附加信息
          }
        }

        records.push({ name, startTime: start.time, endTime, duration })

        if (duration > threshold && onSlowRender) {
          onSlowRender(duration, name)
        }

        return duration
      } catch (err) {
        if (onError) onError(err as Error)
        return 0
      }
    },

    measure(name: string, startName: string, endName: string) {
      if (!enabled) return null

      try {
        const start = startTimes.get(startName)
        const end = startTimes.get(endName)
        const measure = typeof performance !== 'undefined' && performance.measure
          ? performance.measure(name, start?.mark ?? startName, end?.mark ?? endName)
          : null

        const record: PerformanceRecord = {
          name,
          startTime: measure?.startTime ?? start?.time ?? 0,
          endTime: measure ? measure.startTime + measure.duration : (end?.time ?? 0),
          duration: measure?.duration ?? ((end?.time ?? 0) - (start?.time ?? 0))
        }
        records.push(record)
        return record
      } catch (err) {
        if (onError) onError(err as Error)
        return null
      }
    },

    getMeasures() {
      return [...records]
    },

    clear() {
      records.length = 0
      startTimes.clear()
      try {
        if (typeof performance !== 'undefined') {
          if (performance.clearMarks) performance.clearMarks()
          if (performance.clearMeasures) performance.clearMeasures()
        }
      } catch (err) {
        if (onError) onError(err as Error)
      }
    }
  }
}

// 错误类型枚举
export enum ComponentErrorType {
  LOAD_ERROR = 'LOAD_ERROR',
  RENDER_ERROR = 'RENDER_ERROR',
  VALIDATION_ERROR = 'VALIDATION_ERROR',
  TIMEOUT_ERROR = 'TIMEOUT_ERROR',
  NETWORK_ERROR = 'NETWORK_ERROR',
  UNKNOWN_ERROR = 'UNKNOWN_ERROR'
}

// 增强的错误类
export class ComponentError extends Error {
  public readonly type: ComponentErrorType
  public readonly component: any
  public readonly timestamp: number
  public readonly retryCount: number

  constructor(
    message: string, 
    type: ComponentErrorType = ComponentErrorType.UNKNOWN_ERROR,
    component?: any,
    retryCount: number = 0
  ) {
    super(message)
    this.name = 'ComponentError'
    this.type = type
    this.component = component
    this.timestamp = Date.now()
    this.retryCount = retryCount
  }
}

// 错误分类函数
const classifyError = (err: Error): ComponentErrorType => {
  if (err instanceof ComponentError) return err.type

  const message = err.message.toLowerCase()
  
  if (message.includes('timeout') || message.includes('超时')) {
    return ComponentErrorType.TIMEOUT_ERROR
  }
  
  if (message.includes('network') || message.includes('fetch') || message.includes('网络')) {
    return ComponentErrorType.NETWORK_ERROR
  }
  
  if (message.includes('invalid') || message.includes('无效') || message.includes('validation')) {
    return ComponentErrorType.VALIDATION_ERROR
  }
  
  if (message.includes('render') || message.includes('渲染')) {
    return ComponentErrorType.RENDER_ERROR
  }
  
  if (message.includes('load') || message.includes('import') || message.includes('加载')) {
    return ComponentErrorType.LOAD_ERROR
  }
  
  return ComponentErrorType.UNKNOWN_ERROR
}

// 内置提示文案（可被 setMessages 覆盖）
export type EwLocale = 'zh-CN' | 'en-US'

export interface EwMessages {
  /** 异步组件加载中的占位文案 */
  loading: string
  /** 加载失败提示文案 */
  loadError: string
  /** 重试按钮文案 */
  retry: string
  /** 各错误类型对应的用户提示 */
  errors: Record<ComponentErrorType, string>
}

const messages: Record<EwLocale, EwMessages> = {
  'zh-CN': {
    loading: '加载中...',
    loadError: '组件加载失败',
    retry: '重试',
    errors: {
      [ComponentErrorType.LOAD_ERROR]: '组件加载失败，请检查网络连接',
      [ComponentErrorType.RENDER_ERROR]: '组件渲染异常，请刷新页面重试',
      [ComponentErrorType.VALIDATION_ERROR]: '组件配置有误，请检查参数',
      [ComponentErrorType.TIMEOUT_ERROR]: '组件加载超时，请稍后重试',
      [ComponentErrorType.NETWORK_ERROR]: '网络连接异常，请检查网络状态',
      [ComponentErrorType.UNKNOWN_ERROR]: '发生未知错误，请稍后重试'
    }
  },
  'en-US': {
    loading: 'Loading...',
    loadError: 'Failed to load component',
    retry: 'Retry',
    errors: {
      [ComponentErrorType.LOAD_ERROR]: 'Failed to load the component, please check your network connection',
      [ComponentErrorType.RENDER_ERROR]: 'Component render error, please refresh and try again',
      [ComponentErrorType.VALIDATION_ERROR]: 'Invalid component configuration, please check the props',
      [ComponentErrorType.TIMEOUT_ERROR]: 'Component load timed out, please try again later',
      [ComponentErrorType.NETWORK_ERROR]: 'Network error, please check your connection',
      [ComponentErrorType.UNKNOWN_ERROR]: 'An unknown error occurred, please try again later'
    }
  }
}

let currentLocale: EwLocale = 'zh-CN'

/** 切换内置提示文案的语言，默认 zh-CN */
export const setLocale = (locale: EwLocale): void => {
  currentLocale = locale
}

/** 获取当前语言 */
export const getLocale = (): EwLocale => currentLocale

/** 覆盖或扩展某个语言的内置文案 */
export const setMessages = (locale: EwLocale, partial: Partial<EwMessages>): void => {
  messages[locale] = {
    ...messages[locale],
    ...partial,
    errors: { ...messages[locale].errors, ...(partial.errors || {}) }
  }
}

/** 读取内置 UI 文案 */
export const t = (key: 'loading' | 'loadError' | 'retry'): string =>
  messages[currentLocale][key]

/** 读取指定错误类型对应的用户提示 */
const getErrorMessage = (type: ComponentErrorType): string =>
  messages[currentLocale].errors[type] ||
  messages[currentLocale].errors[ComponentErrorType.UNKNOWN_ERROR]

export interface ErrorReportPayload {
  message: string
  type: ComponentErrorType
  stack?: string
  component: string
  timestamp: number
  retryCount: number
  userAgent: string
}

// 错误处理函数
export const handleComponentError = (
  err: Error,
  component: any,
  options: ErrorHandlerOptions = {}
) => {
  const {
    showUserMessage = true,
    retryCount = 0,
    maxRetries = 3,
    onReport
  } = options

  // 创建增强的错误对象
  const errorType = classifyError(err)
  const componentError = err instanceof ComponentError ? err : new ComponentError(
    err.message,
    errorType,
    component,
    retryCount
  )

  // 记录错误（根据错误类型使用不同的日志级别）
  if (errorType === ComponentErrorType.VALIDATION_ERROR) {
    warn('组件验证错误:', componentError.message)
  } else if (errorType === ComponentErrorType.NETWORK_ERROR) {
    error('网络错误:', componentError.message)
  } else {
    warn('组件错误:', componentError.message)
  }

  // 真正的上报交给用户提供的适配器，没有适配器时不做任何伪装上报
  if (onReport) {
    try {
      onReport(componentError, {
        message: componentError.message,
        type: errorType,
        stack: componentError.stack,
        component: getComponentName(component),
        timestamp: componentError.timestamp,
        retryCount,
        userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'Node.js'
      })
    } catch (reportError) {
      warn('错误上报适配器执行失败:', reportError)
    }
  }

  // 显示用户友好的错误消息（仅开发环境提示，UI 由组件本身渲染）
  if (showUserMessage && isDevelopment()) {
    warn(getErrorMessage(errorType))
  }

  // 智能重试提示（实际重试调度由组件负责）
  const shouldRetry = (
    retryCount < maxRetries &&
    errorType !== ComponentErrorType.VALIDATION_ERROR // 验证错误不重试
  )

  if (shouldRetry && isDevelopment()) {
    const retryDelay = Math.min(1000 * Math.pow(2, retryCount), 10000) // 指数退避，最大10秒
    log(`${retryCount + 1}/${maxRetries} 次重试，${retryDelay}ms 后执行`)
  }

  return componentError
}

// 默认插件
export const logPlugin = createPlugin({
  name: 'log',
  beforeRender(component, props, context) {
    const componentName = getComponentName(component)
    context.utils.log(`开始渲染组件: ${componentName}`, {
      component,
      props: Object.keys(props || {})
    })
  },
  afterRender(component, _props, context) {
    const componentName = getComponentName(component)
    context.utils.log(`组件渲染完成: ${componentName}`)
  },
  onError(err, context) {
    context.utils.warn(`组件渲染错误: ${err.message}`)
  }
})

// 获取组件名称的辅助函数
export const getComponentName = (component: any): string => {
  if (!component) return 'Unknown'
  
  // 如果是字符串，直接返回
  if (typeof component === 'string') return component
  
  // 如果有 name 属性且不为空
  if (component.name && component.name !== 'default') return component.name
  
  // 如果有 __name 属性（Vue SFC 编译后的名称）
  if (component.__name) return component.__name
  
  // 如果有 displayName 属性（React风格的名称）
  if (component.displayName) return component.displayName
  
  // 如果是函数，尝试获取函数名
  if (typeof component === 'function') {
    // 对于异步组件，尝试从函数字符串中提取文件名
    const funcStr = component.toString()
    const importMatch = funcStr.match(/import\(['"`]([^'"`]+)['"`]\)/)
    if (importMatch) {
      const path = importMatch[1]
      const fileName = path.split('/').pop()?.replace(/\.(vue|js|ts)$/, '')
      if (fileName) return fileName
    }
    
    if (component.name && component.name !== 'anonymous') return component.name
    return 'AsyncComponent'
  }
  
  // 如果是对象，尝试获取构造函数名
  if (typeof component === 'object') {
    if (component.constructor && component.constructor.name && component.constructor.name !== 'Object') {
      return component.constructor.name
    }
    return 'Component'
  }
  
  return 'Unknown'
}

export const performancePlugin = createPlugin({
  name: 'performance',
  beforeRender(component, props, context) {
    const componentName = getComponentName(component)
    const markId = `render-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`
    
    // 保存标记ID到context中，确保afterRender能找到对应的标记
    context.data.performanceMarkId = markId
    context.data.componentName = componentName
    
    // 兼容性检查
    if (typeof performance !== 'undefined' && performance.mark) {
      try {
        performance.mark(`${markId}-start`)
      } catch (err) {
        // 如果performance.mark失败，使用fallback
        context.data.fallbackStartTime = Date.now()
      }
    } else {
      // Performance API 不可用时的fallback
      context.data.fallbackStartTime = Date.now()
    }
    
    context.data.renderStartTime = typeof performance !== 'undefined' && performance.now
      ? performance.now()
      : Date.now()
  },
  afterRender(component, _props, context) {
    const endTime = typeof performance !== 'undefined' && performance.now
      ? performance.now()
      : Date.now()
    const startTime = context.data.renderStartTime || context.data.fallbackStartTime
    const markId = context.data.performanceMarkId
    const componentName = context.data.componentName || getComponentName(component)
    
    if (startTime) {
      const duration = endTime - startTime
      
      // 尝试使用 Performance API
      if (typeof performance !== 'undefined' && performance.mark && performance.measure) {
        try {
          performance.mark(`${markId}-end`)
          performance.measure(
            `render-${componentName}`,
            `${markId}-start`,
            `${markId}-end`
          )
        } catch (err) {
          // Performance API 失败时静默处理
          context.utils.log(`组件渲染耗时: ${duration.toFixed(2)}ms (fallback)`)
          return
        }
      }
      
      context.utils.log(`组件渲染耗时: ${duration.toFixed(2)}ms`)
      
      // 性能警告阈值
      if (duration > 16.67) { // 60fps = 16.67ms per frame
        context.utils.warn(`组件渲染较慢: ${componentName} (${duration.toFixed(2)}ms)`)
      }
    }
  }
})

export const errorPlugin = createPlugin({
  name: 'error-handler',
  onError(err, context) {
    error('组件错误:', err.message, err.stack, context.component)
  }
})