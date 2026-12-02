import EwVueComponent from './component'
import { destroyGlobalResources, globalCache } from './global'
import * as utils from './utils'
import * as plugin from './plugin'
import type * as types from './types'
import type { App, Component } from 'vue'
import type { ComponentType } from './types'

// 构建时由 Rollup 注入，源码直接运行时降级为 dev
declare const __EW_VERSION__: string | undefined

// 主组件
export { EwVueComponent }

// 全局资源管理
export { destroyGlobalResources }

// 工具函数模块
export { utils }

// 插件系统模块
export { plugin }

// 类型定义模块
export { types }

// 国际化
export { setLocale, getLocale, setMessages } from './utils'
export type { EwLocale, EwMessages } from './utils'

// 开发工具
export { enableDevtools, disableDevtools } from './devtools'
export type { DevtoolsOptions } from './devtools'

// 直接导出常用工具函数
export { 
  isDevelopment, 
  warn, 
  log, 
  error,
  isComponent,
  isAsyncComponent,
  validateComponent,
  getComponentKey,
  ComponentError,
  ComponentErrorType 
} from './utils'

// 直接导出插件相关函数
export {
  installPlugin,
  uninstallPlugin,
  getPluginManager,
  createCustomPlugin
} from './plugin'

// 版本信息（构建时注入，避免把整份 package.json 打进产物）
export const version = typeof __EW_VERSION__ !== 'undefined' && __EW_VERSION__
  ? __EW_VERSION__
  : '0.0.0-dev'

// 库信息
export const libraryInfo = {
  name: 'ew-vue-component',
  version,
  description: 'A powerful Vue 3 dynamic component wrapper',
  author: 'eveningwater <854806732@qq.com>',
  license: 'MIT'
}

// 插件安装函数（Vue 插件标准）
export const install = (app: App, options?: { globalPlugins?: plugin.Plugin[], [key: string]: any }) => {
  app.component('EwVueComponent', EwVueComponent)
  
  // 可选的全局配置
  if (options?.globalPlugins) {
    const pluginManager = plugin.getPluginManager()
    options.globalPlugins.forEach((p: plugin.Plugin) => {
      pluginManager.register(p.name, p)
    })
  }
}

/**
 * 预加载异步组件：把解析结果写入全局缓存，
 * 后续 <EwVueComponent :is="loader" cache /> 可以直接命中缓存
 */
export const preload = async (component: ComponentType): Promise<Component | undefined> => {
  const key = utils.getComponentKey(component)

  const cached = globalCache.get(key)
  if (cached) return cached

  if (!utils.isAsyncComponent(component)) {
    return component as Component
  }

  const loader = typeof component === 'function'
    ? component as () => Promise<Component>
    : (component as any).__asyncLoader as () => Promise<Component>

  const resolved = await loader()
  if (resolved) {
    globalCache.set(key, resolved)
  }
  return resolved
}

// 带 install 的组件，支持 app.use(EwVueComponent)
export const withInstall = <T extends Component>(component: T) => {
  ;(component as any).install = (app: App, options?: { globalPlugins?: plugin.Plugin[] }) => {
    install(app, options)
  }
  return component as T & { install: typeof install }
}

// 默认导出（已挂载 install，可直接 app.use）
export default withInstall(EwVueComponent)