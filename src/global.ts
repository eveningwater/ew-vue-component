import {
  createCache,
  createPluginManager,
  createPerformanceMonitor,
  log,
  logPlugin,
  performancePlugin,
  errorPlugin,
  warn
} from './utils'
import { setRuntime } from './runtime'

// ---------------------------------------------------------------------------
// 全局单例：缓存 / 插件管理器 / 性能监控器
// 只在主入口（src/index.ts）引入；core 入口不引入本模块，
// 因此 core 产物不包含全局缓存、默认插件与性能监控。
// ---------------------------------------------------------------------------

export const globalCache = createCache({
  maxSize: 200,
  ttl: 300000, // 5分钟
  onEvict: (key: string) => {
    log(`缓存项已过期: ${key}`)
  }
})

export const globalPluginManager = createPluginManager()

globalPluginManager.register('log', logPlugin)
globalPluginManager.register('performance', performancePlugin)
globalPluginManager.register('error-handler', errorPlugin)

export const globalPerformanceMonitor = createPerformanceMonitor({
  enabled: true,
  threshold: 100,
  onSlowRender: (duration, component) => {
    warn(`组件渲染较慢: ${component} (${duration.toFixed(2)}ms)`)
  }
})

setRuntime({
  cache: globalCache,
  plugins: globalPluginManager,
  performance: globalPerformanceMonitor
})

export const destroyGlobalResources = () => {
  globalCache.destroy()
  globalPerformanceMonitor.clear()
}