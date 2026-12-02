import type { CacheManager, PerformanceMonitor, PluginManager } from './types'

/**
 * 运行时依赖槽位。
 * 这里只保存可空引用，不 import 任何模块（只 import type），
 * 因此 core 入口不引入全局缓存 / 插件 / 性能监控时也能正常渲染。
 */
export interface EwRuntime {
  cache: CacheManager | null
  plugins: PluginManager | null
  performance: PerformanceMonitor | null
}

const runtime: EwRuntime = {
  cache: null,
  plugins: null,
  performance: null
}

/** 由 global.ts 在模块初始化时注入全局实例 */
export const setRuntime = (options: Partial<EwRuntime>): void => {
  Object.assign(runtime, options)
}

export const getRuntime = (): EwRuntime => runtime

// ---------------------------------------------------------------------------
// 实例观察者（供 devtools 使用，未启用时为空，组件侧零额外开销）
// ---------------------------------------------------------------------------

export type EwInstanceStatus = 'loading' | 'error' | 'ok'

export interface EwInstanceInfo {
  id: string
  name: string
  status: EwInstanceStatus
  /** 最近一次加载耗时（ms），无性能监控时为 null */
  loadTime: number | null
  retries: number
  cacheHits: number
  error: string | null
  reload: () => void
}

export type EwInstanceEvent = 'register' | 'update' | 'unregister'

export type EwInstanceObserver = (event: EwInstanceEvent, info: EwInstanceInfo) => void

let instanceObserver: EwInstanceObserver | null = null

export const setInstanceObserver = (observer: EwInstanceObserver | null): void => {
  instanceObserver = observer
}

export const getInstanceObserver = (): EwInstanceObserver | null => instanceObserver

export const notifyInstance = (event: EwInstanceEvent, info: EwInstanceInfo): void => {
  if (instanceObserver) instanceObserver(event, info)
}