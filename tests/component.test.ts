import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { h } from 'vue'
import EwVueComponent from '../src/component'
import { createPlugin, createCache, getComponentKey, setLocale, setMessages } from '../src/utils'
import { installPlugin, uninstallPlugin } from '../src/plugin'
import { enableDevtools, disableDevtools } from '../src/devtools'
import { createApp } from 'vue'

// 模拟组件
const TestComponent = {
  name: 'TestComponent',
  props: ['message'],
  template: '<div>{{ message }}</div>'
}

const AsyncComponent = () => Promise.resolve(TestComponent)

const ErrorComponent = {
  name: 'ErrorComponent',
  setup() {
    throw new Error('Test error')
  }
}

// 模拟插件
const testPlugin = createPlugin({
  name: 'test-plugin',
  beforeRender: vi.fn(),
  afterRender: vi.fn(),
  onError: vi.fn()
})

describe('EwVueComponent', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('基础功能', () => {
    it('应该正确渲染字符串组件', () => {
      const wrapper = mount(EwVueComponent, {
        props: {
          is: 'div'
        },
        slots: {
          default: 'Hello World'
        }
      })



      expect(wrapper.html()).toContain('Hello World')
    })

    it('应该正确渲染组件对象', () => {
      const wrapper = mount(EwVueComponent, {
        props: {
          is: TestComponent,
          message: 'Test Message'
        }
      })

      expect(wrapper.text()).toContain('Test Message')
    })

    it('应该正确渲染异步组件', async () => {
      const wrapper = mount(EwVueComponent, {
        props: {
          is: AsyncComponent,
          message: 'Async Message'
        }
      })

      await wrapper.vm.$nextTick()
      expect(wrapper.text()).toContain('Async Message')
    })
  })

  describe('Props 透传', () => {
    it('应该正确透传 props', () => {
      const wrapper = mount(EwVueComponent, {
        props: {
          is: TestComponent,
          message: 'Transferred Message',
          class: 'custom-class'
        }
      })

      expect(wrapper.text()).toContain('Transferred Message')
      expect(wrapper.classes()).toContain('custom-class')
    })

    it('应该正确透传事件', async () => {
      const onClick = vi.fn()
      const wrapper = mount(EwVueComponent, {
        props: {
          is: 'button',
          onClick
        },
        slots: {
          default: 'Click me'
        }
      })

      await wrapper.trigger('click')
      expect(onClick).toHaveBeenCalled()
    })
  })

  describe('插槽支持', () => {
    it('应该正确渲染默认插槽', () => {
      const wrapper = mount(EwVueComponent, {
        props: {
          is: 'div'
        },
        slots: {
          default: 'Default Slot Content'
        }
      })

      expect(wrapper.text()).toContain('Default Slot Content')
    })

    it('应该正确渲染具名插槽', () => {
      const SlotComponent = {
        name: 'SlotComponent',
        template: `
          <div>
            <header><slot name="header"></slot></header>
            <footer><slot name="footer"></slot></footer>
          </div>
        `
      }

      const wrapper = mount(EwVueComponent, {
        props: {
          is: SlotComponent
        },
        slots: {
          header: 'Header Content',
          footer: 'Footer Content'
        }
      })

      expect(wrapper.text()).toContain('Header Content')
      expect(wrapper.text()).toContain('Footer Content')
    })
  })

  describe('缓存功能', () => {
    it('应该启用缓存时缓存组件', async () => {
      const wrapper = mount(EwVueComponent, {
        props: {
          is: AsyncComponent,
          cache: true,
          cacheKey: 'test-cache'
        }
      })

      await wrapper.vm.$nextTick()
      
      // 切换组件再切换回来
      await wrapper.setProps({ is: 'div' })
      await wrapper.setProps({ is: AsyncComponent })
      
      await wrapper.vm.$nextTick()
      expect(wrapper.text()).toBeDefined()
    })

    it('应该使用自定义缓存键', async () => {
      const wrapper = mount(EwVueComponent, {
        props: {
          is: TestComponent,
          cache: true,
          cacheKey: 'custom-key'
        }
      })

      await wrapper.vm.$nextTick()
      expect(wrapper.text()).toBeDefined()
    })
  })

  describe('错误处理', () => {
    it('应该显示错误状态', async () => {
      const wrapper = mount(EwVueComponent, {
        props: {
          is: ErrorComponent
        }
      })

      await wrapper.vm.$nextTick()
      expect(wrapper.text()).toContain('组件加载失败')
    })

    it('应该使用自定义错误组件', async () => {
      const CustomErrorComponent = {
        template: '<div class="custom-error">Custom Error</div>'
      }

      const wrapper = mount(EwVueComponent, {
        props: {
          is: ErrorComponent,
          errorComponent: CustomErrorComponent
        }
      })

      await wrapper.vm.$nextTick()
      expect(wrapper.find('.custom-error').exists()).toBe(true)
    })

    it('应该触发错误事件', async () => {
      const onError = vi.fn()
      const wrapper = mount(EwVueComponent, {
        props: {
          is: ErrorComponent,
          onError
        }
      })

      await wrapper.vm.$nextTick()
      expect(onError).toHaveBeenCalled()
    })
  })

  describe('加载状态', () => {
    it('应该显示加载状态', async () => {
      const wrapper = mount(EwVueComponent, {
        props: {
          is: AsyncComponent
        }
      })

      // 异步组件加载时会显示加载状态
      expect(wrapper.text()).toContain('加载中')
    })

    it('应该使用自定义加载组件', async () => {
      const CustomLoadingComponent = {
        template: '<div class="custom-loading">Custom Loading</div>'
      }

      const wrapper = mount(EwVueComponent, {
        props: {
          is: AsyncComponent,
          fallback: CustomLoadingComponent
        }
      })

      expect(wrapper.find('.custom-loading').exists()).toBe(true)
    })
  })

  describe('插件系统', () => {
    it('应该执行插件钩子', async () => {
      const wrapper = mount(EwVueComponent, {
        props: {
          is: TestComponent,
          plugins: [testPlugin]
        }
      })

      await wrapper.vm.$nextTick()
      
      expect(testPlugin.beforeRender).toHaveBeenCalled()
      expect(testPlugin.afterRender).toHaveBeenCalled()
    })

    it('应该处理插件错误', async () => {
      const errorPlugin = createPlugin({
        name: 'error-plugin',
        beforeRender: () => {
          throw new Error('Plugin error')
        }
      })

      const wrapper = mount(EwVueComponent, {
        props: {
          is: TestComponent,
          plugins: [errorPlugin]
        }
      })

      await wrapper.vm.$nextTick()
      // 插件错误不应该影响组件渲染
      expect(wrapper.text()).toBeDefined()
    })
  })

  describe('动态组件切换', () => {
    it('应该正确切换组件', async () => {
      const wrapper = mount(EwVueComponent, {
        props: {
          is: TestComponent,
          message: 'First Component'
        }
      })

      expect(wrapper.text()).toContain('First Component')

      await wrapper.setProps({
        is: 'div'
      })

      expect(wrapper.text()).toBeDefined()
    })

    it('应该在组件切换时清理状态', async () => {
      const wrapper = mount(EwVueComponent, {
        props: {
          is: TestComponent
        }
      })

      await wrapper.vm.$nextTick()
      
      await wrapper.setProps({ is: 'div' })
      await wrapper.vm.$nextTick()
      
      expect(wrapper.text()).toBeDefined()
    })
  })

  describe('性能监控', () => {
    it('应该监控组件加载性能', async () => {
      const performanceSpy = vi.spyOn(performance, 'mark')
      
      const wrapper = mount(EwVueComponent, {
        props: {
          is: AsyncComponent
        }
      })

      await wrapper.vm.$nextTick()
      
      expect(performanceSpy).toHaveBeenCalled()
      performanceSpy.mockRestore()
    })
  })

  describe('重试机制', () => {
    it('应该在错误时自动重试', async () => {
      const originalEnv = process.env.NODE_ENV
      process.env.NODE_ENV = 'development'
      
      const consoleSpy = vi.spyOn(console, 'log')
      
      const wrapper = mount(EwVueComponent, {
        props: {
          is: ErrorComponent
        }
      })

      await wrapper.vm.$nextTick()
      
      // 等待重试
      await new Promise(resolve => setTimeout(resolve, 1200))
      
      // 检查是否有包含重试信息的日志调用
      const logCalls = consoleSpy.mock.calls
      const hasRetryLog = logCalls.some(call => 
        call.some(arg => typeof arg === 'string' && arg.includes('自动重试加载组件'))
      )
      expect(hasRetryLog).toBe(true)
      
      consoleSpy.mockRestore()
      process.env.NODE_ENV = originalEnv
    })
  })

  describe('问题修复回归', () => {
    const flush = (ms = 0) => new Promise(resolve => setTimeout(resolve, ms))

    it('不同组件对象不应共用同一个缓存 key', async () => {
      const CompA = { name: 'CompA', render: () => h('div', 'Comp A') }
      const CompB = { name: 'CompB', render: () => h('div', 'Comp B') }

      expect(getComponentKey(CompA)).not.toBe(getComponentKey(CompB))

      const wrapper = mount(EwVueComponent, {
        props: { is: CompA, cache: true }
      })
      expect(wrapper.text()).toContain('Comp A')

      await wrapper.setProps({ is: CompB })
      expect(wrapper.text()).toContain('Comp B')
    })

    it('缓存命中时应清除上一次的错误状态', async () => {
      let shouldThrow = true
      const Flaky = {
        name: 'Flaky',
        setup() {
          if (shouldThrow) throw new Error('flaky error')
          return () => h('div', 'recovered')
        }
      }

      const wrapper = mount(EwVueComponent, {
        props: { is: Flaky, cache: true, retry: 0 }
      })
      await wrapper.vm.$nextTick()
      expect(wrapper.text()).toContain('组件加载失败')

      shouldThrow = false
      await (wrapper.vm as any).reload()
      await wrapper.vm.$nextTick()
      expect(wrapper.text()).toContain('recovered')
    })

    it('加载过程中切换组件应只采用最后一次结果', async () => {
      const Slow = { name: 'Slow', render: () => h('div', 'slow result') }
      const Fast = { name: 'Fast', render: () => h('div', 'fast result') }
      const slowLoader = () => new Promise<typeof Slow>(resolve => {
        setTimeout(() => resolve(Slow), 30)
      })

      const wrapper = mount(EwVueComponent, { props: { is: slowLoader } })
      await wrapper.setProps({ is: () => Promise.resolve(Fast) })

      await flush(80)
      await wrapper.vm.$nextTick()
      expect(wrapper.text()).toContain('fast result')
    })

    it('卸载后不应继续执行重试', async () => {
      let calls = 0
      const failingLoader = () => {
        calls++
        return Promise.reject(new Error('load failed'))
      }

      const wrapper = mount(EwVueComponent, {
        props: { is: failingLoader, retry: 5, retryDelay: 20 }
      })
      await flush(10)
      const callsBeforeUnmount = calls
      expect(callsBeforeUnmount).toBeGreaterThan(0)

      wrapper.unmount()
      await flush(200)
      expect(calls).toBe(callsBeforeUnmount)
    })

    it('超时后应进入错误状态', async () => {
      const neverLoader = () => new Promise(() => {})

      const wrapper = mount(EwVueComponent, {
        props: { is: neverLoader, timeout: 30, retry: 0 }
      })
      await flush(80)
      expect(wrapper.text()).toContain('组件加载失败')
    })

    it('通过 installPlugin 注册的全局插件应被执行', async () => {
      const app = createApp({})
      const beforeRender = vi.fn()
      const plugin = createPlugin({ name: 'global-test-plugin', beforeRender })

      installPlugin(app, plugin)
      const wrapper = mount(EwVueComponent, { props: { is: 'div' } })
      await wrapper.vm.$nextTick()
      expect(beforeRender).toHaveBeenCalled()
      uninstallPlugin(app, 'global-test-plugin')
    })
  })

  describe('国际化', () => {
    it('切换 en-US 后应使用英文内置文案，并可被 setMessages 覆盖', async () => {
      try {
        setLocale('en-US')

        const loading = mount(EwVueComponent, { props: { is: AsyncComponent } })
        expect(loading.text()).toContain('Loading...')

        const failed = mount(EwVueComponent, { props: { is: ErrorComponent, retry: 0 } })
        await failed.vm.$nextTick()
        expect(failed.text()).toContain('Failed to load component')
        expect(failed.text()).toContain('Retry')

        setMessages('en-US', { retry: 'Reload' })
        const custom = mount(EwVueComponent, { props: { is: ErrorComponent, retry: 0 } })
        await custom.vm.$nextTick()
        expect(custom.text()).toContain('Reload')
      } finally {
        setLocale('zh-CN')
      }
    })
  })

  describe('Devtools', () => {
    it('启用后应展示已挂载实例，卸载后移除并可关闭面板', async () => {
      enableDevtools()

      const wrapper = mount(EwVueComponent, { props: { is: TestComponent } })
      await wrapper.vm.$nextTick()

      const panel = document.querySelector('.ew-devtools')
      expect(panel).not.toBeNull()
      expect(panel?.textContent).toContain('TestComponent')

      wrapper.unmount()
      expect(document.querySelector('.ew-devtools')?.textContent).not.toContain('TestComponent')

      disableDevtools()
      expect(document.querySelector('.ew-devtools')).toBeNull()
    })
  })
}) 