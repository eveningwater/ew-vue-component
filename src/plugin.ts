import type { App } from 'vue'
import type { Plugin, PluginManager } from './types'
import { createPlugin, log, warn } from './utils'
import { globalPluginManager } from './global'

const createContext = () => ({
  component: null,
  data: {},
  utils: {
    warn,
    log
  }
})

// 插件安装函数：注册到全局唯一的插件管理器，组件渲染时会真正执行
export const installPlugin = (_app: App, plugin: Plugin) => {
  globalPluginManager.register(plugin.name, plugin)
  
  if (plugin.install) {
    plugin.install(createContext())
  }
  
  log(`插件 ${plugin.name} 已安装`)
}

// 插件卸载函数
export const uninstallPlugin = (_app: App, pluginName: string) => {
  const plugin = globalPluginManager.get(pluginName)
  if (plugin && plugin.uninstall) {
    plugin.uninstall(createContext())
  }
  
  globalPluginManager.unregister(pluginName)
  log(`插件 ${pluginName} 已卸载`)
}

// 获取插件管理器（与组件共用同一个实例）
export const getPluginManager = (): PluginManager => {
  return globalPluginManager
}

// 创建插件
export const createCustomPlugin = (options: Plugin): Plugin => {
  return createPlugin(options)
}

// 默认插件导出
export { logPlugin, performancePlugin, errorPlugin } from './utils'

// 插件类型导出
export type { Plugin, PluginOptions, PluginManager } from './types'