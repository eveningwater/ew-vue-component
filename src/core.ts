/**
 * 瘦身入口：只包含渲染内核 + 工具函数 + 类型。
 * 不引入全局缓存、默认插件、性能监控与 devtools，
 * 适合体积敏感、不需要全局能力的场景。
 *
 * 用法：import { EwVueComponent } from 'ew-vue-component/core'
 */
import EwVueComponent from './component'

export { EwVueComponent }

export * from './utils'
export * from './types'

export default EwVueComponent