import type { Component, VNode } from 'vue'

// 组件类型
export type ComponentType = string | Component | ComponentObject | (() => Promise<Component>)

// 组件对象接口
export interface ComponentObject {
  render: () => VNode
  name?: string
  props?: Record<string, any>
  emits?: string[]
  setup?: () => any
}

// 插件接口
export interface Plugin {
  name: string
  /** 数值越大越先执行，默认 0 */
  priority?: number
  beforeRender?: (component: any, props: any, context: PluginContext) => void
  afterRender?: (component: any, props: any, context: PluginContext) => void
  onError?: (error: Error, context: PluginContext) => void
  install?: (context: PluginContext) => void
  uninstall?: (context: PluginContext) => void
}

// 插件配置与插件结构一致，保留该别名以兼容旧代码
export type PluginOptions = Plugin

// 插件上下文
export interface PluginContext {
  component: any
  data: Record<string, any>
  utils: {
    warn: (message: string) => void
    log: (message: string, data?: any) => void
  }
}

// 组件 Props
export interface EwVueComponentProps {
  is: ComponentType
  /** 加载中展示的组件（fallback 的别名，二者同时存在时优先 loading） */
  loading?: ComponentType
  /** 加载中展示的组件（历史命名） */
  fallback?: ComponentType
  errorComponent?: ComponentType
  /** 延迟多久展示加载态（毫秒），默认 0 */
  delay?: number
  /** 加载超时时间（毫秒），0 表示不限制 */
  timeout?: number
  /** 失败后的最大重试次数，默认 3 */
  retry?: number
  /** 重试基础间隔（毫秒），支持函数按重试次数自定义 */
  retryDelay?: number | ((attempt: number) => number)
  cache?: boolean
  cacheKey?: string
  cacheTtl?: number
  plugins?: Plugin[]
  /** 错误上报适配器，例如接入 Sentry */
  onErrorReport?: (error: Error, info: ErrorReportInfo) => void
}

// 错误上报信息
export interface ErrorReportInfo {
  message: string
  type: string
  stack?: string
  component: string
  timestamp: number
  retryCount: number
  userAgent: string
}

// 组件事件
export interface EwVueComponentEmits {
  error: [error: Error]
}

// 组件实例暴露的方法（通过 ref 调用）
export interface EwVueComponentExpose {
  /** 重新加载当前组件 */
  reload: () => Promise<void>
  /** 是否处于加载中 */
  isLoading: boolean
  /** 当前错误，null 表示没有错误 */
  error: Error | null
  /** 当前解析后的组件 */
  currentComponent: Component | string | null
}

// 缓存选项
export interface CacheOptions {
  maxSize?: number
  ttl?: number
  onEvict?: (key: string, value: any) => void
}

// 缓存管理器
export interface CacheManager {
  set(key: string, value: any): void
  get(key: string): any
  has(key: string): boolean
  delete(key: string): boolean
  clear(): void
  /** 直接丢弃所有数据，不触发 onEvict（用于实例卸载） */
  destroy(): void
  size(): number
  keys(): string[]
  values(): any[]
  entries(): [string, any][]
}

// 异步组件选项
export interface AsyncComponentOptions {
  delay?: number
  timeout?: number
  onError?: (error: Error) => void
}

// 错误边界选项
export interface ErrorBoundaryOptions {
  fallback?: Component | ((error: Error) => VNode)
  onError?: (error: Error, errorInfo: any) => void
  resetKeys?: any[]
}

// 性能监控选项
export interface PerformanceOptions {
  enabled?: boolean
  threshold?: number
  onSlowRender?: (duration: number, component: any) => void
  onError?: (error: Error) => void
}

// 一次性能采样的记录
export interface PerformanceRecord {
  name: string
  startTime: number
  endTime: number
  duration: number
}

// 性能监控器
export interface PerformanceMonitor {
  start(name: string): void
  end(name: string): number
  measure(name: string, startName: string, endName: string): PerformanceRecord | null
  getMeasures(): PerformanceRecord[]
  clear(): void
}

// 插件管理器
export interface PluginManager {
  register(name: string, plugin: Plugin): void
  get(name: string): Plugin | undefined
  has(name: string): boolean
  unregister(name: string): boolean
  create(config: Record<string, any>): Plugin[]
  list(): string[]
  clear(): void
}

// 组件选项
export interface ComponentOptions {
  name?: string
  props?: string[] | Record<string, any>
  render: () => VNode
  setup?: () => any
}

// 错误处理选项
export interface ErrorHandlerOptions {
  reportToServer?: boolean
  showUserMessage?: boolean
  retryCount?: number
  maxRetries?: number
  /** 收到错误后的上报回调（替代此前的假上报） */
  onReport?: (error: Error, info: ErrorReportInfo) => void
}