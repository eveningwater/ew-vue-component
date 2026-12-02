# EwVueComponent API

## 概述

EwVueComponent 是一个强大的 Vue 3 动态组件包装器，支持多种组件类型的动态切换，包括 HTML 标签、Vue 组件、异步组件和组件对象。

## 基础用法

```vue
<!-- HTML 标签 -->
<EwVueComponent is="div" />

<!-- Vue 组件 -->
<EwVueComponent :is="MyComponent" />

<!-- 组件对象 -->
<EwVueComponent :is="componentObject" />

<!-- 异步组件 -->
<EwVueComponent :is="asyncComponent" />
```

## Props

### is

- **类型**: `string | Component | ComponentObject | (() => Promise<Component>)`
- **必需**: 是
- **描述**: 要渲染的组件类型

```vue
<template>
  <!-- 字符串组件 (HTML 标签) -->
  <EwVueComponent is="div" />
  
  <!-- Vue 组件 -->
  <EwVueComponent :is="MyComponent" />
  
  <!-- 组件对象 -->
  <EwVueComponent :is="componentObject" />
  
  <!-- 异步组件 -->
  <EwVueComponent :is="asyncComponent" />
</template>

<script setup>
import { ref } from 'vue'
import { EwVueComponent } from 'ew-vue-component'

// Vue 组件
const MyComponent = {
  name: 'MyComponent',
  template: '<div>Hello World</div>'
}

// 组件对象
const componentObject = {
  render() {
    return h('div', 'Hello from render function')
  }
}

// 异步组件
const asyncComponent = () => import('./MyAsyncComponent.vue')
</script>
```

### fallback

- **类型**: `string | Component | ComponentObject`
- **默认值**: `undefined`
- **描述**: 加载中展示的组件（历史命名，等同于 `loading`，两者同时存在时优先 `loading`）

```vue
<template>
  <EwVueComponent 
    :is="currentComponent"
    fallback="div"
  >
    <template #default>
      <p>主要内容</p>
    </template>
  </EwVueComponent>
</template>

<script setup>
import { ref } from 'vue'
import { EwVueComponent } from 'ew-vue-component'

const currentComponent = ref('UnstableComponent')
</script>
```

### loading

- **类型**: `string | Component | ComponentObject`
- **默认值**: `undefined`
- **描述**: 加载异步组件时展示的组件（`fallback` 的推荐替代写法）

```vue
<template>
  <EwVueComponent :is="asyncComponent" :loading="LoadingSpinner" />
</template>
```

### delay

- **类型**: `number`
- **默认值**: `0`
- **描述**: 延迟多少毫秒再展示加载态，网络很快时不闪烁

### timeout

- **类型**: `number`
- **默认值**: `0`（不限制）
- **描述**: 异步组件加载超时时间，超时后进入错误态；单位毫秒

### retry

- **类型**: `number`
- **默认值**: `3`
- **描述**: 加载失败后的最大重试次数，`0` 表示不重试

### retryDelay

- **类型**: `number | ((attempt: number) => number)`
- **默认值**: `1000`
- **描述**: 首次重试的基础间隔（毫秒），后续按指数退避递增，单次最长 10 秒

```vue
<template>
  <EwVueComponent
    :is="asyncComponent"
    :retry="2"
    :retry-delay="(attempt) => attempt * 500"
    @retry="(n) => console.log('第', n, '次重试')"
  />
</template>
```

### onErrorReport

- **类型**: `(error: Error, info: ErrorReportInfo) => void`
- **默认值**: `undefined`
- **描述**: 错误上报适配器，组件不再伪造「上报服务器」，需要接入 Sentry 等平台时传入该回调

```vue
<template>
  <EwVueComponent :is="asyncComponent" :on-error-report="report" />
</template>

<script setup>
const report = (error, info) => {
  Sentry.captureException(error, { extra: info })
}
</script>
```

### errorComponent

- **类型**: `string | Component | ComponentObject`
- **默认值**: `undefined`
- **描述**: 自定义错误组件

```vue
<template>
  <EwVueComponent 
    :is="currentComponent"
    :error-component="ErrorComponent"
  />
</template>

<script setup>
import { ref, h } from 'vue'
import { EwVueComponent } from 'ew-vue-component'

const currentComponent = ref('BrokenComponent')

const ErrorComponent = {
  render() {
    return h('div', { class: 'error' }, [
      h('h3', '组件加载失败'),
      h('p', '请稍后重试')
    ])
  }
}
</script>
```

### cache

- **类型**: `boolean`
- **默认值**: `false`
- **描述**: 是否启用组件缓存

### cacheKey

- **类型**: `string`
- **默认值**: `''`
- **描述**: 自定义缓存键名

### cacheTtl

- **类型**: `number`
- **默认值**: `300000` (5分钟)
- **描述**: 缓存生存时间，单位为毫秒

```vue
<template>
  <EwVueComponent 
    :is="currentComponent"
    :cache="true"
    cache-key="my-component"
    :cache-ttl="600000"
  />
</template>
```

### plugins

- **类型**: `Plugin[]`
- **默认值**: `[]`
- **描述**: 要使用的插件数组

```vue
<template>
  <EwVueComponent 
    :is="currentComponent"
    :plugins="[logPlugin, performancePlugin]"
  />
</template>
```

## Props 和 Attrs 透传

EwVueComponent 会自动透传所有 props（除了 `is`、`fallback`、`errorComponent`）和 attrs 给目标组件：

```vue
<template>
  <EwVueComponent 
    :is="currentComponent"
    :title="title"
    :count="count"
    :disabled="disabled"
    class="my-component"
    data-testid="test-component"
    @click="handleClick"
    @input="handleInput"
  />
</template>

<script setup>
import { ref } from 'vue'
import { EwVueComponent } from 'ew-vue-component'

const currentComponent = ref('button')
const title = ref('点击我')
const count = ref(0)
const disabled = ref(false)

const handleClick = () => {
  count.value++
}

const handleInput = (value) => {
  console.log('输入:', value)
}
</script>
```

## 插槽透传

EwVueComponent 支持所有类型的插槽透传：

```vue
<template>
  <EwVueComponent :is="currentComponent">
    <!-- 默认插槽 -->
    <template #default>
      <p>默认内容</p>
    </template>
    
    <!-- 具名插槽 -->
    <template #header>
      <h2>头部内容</h2>
    </template>
    
    <!-- 作用域插槽 -->
    <template #item="{ data, index }">
      <div class="item">
        {{ index + 1 }}. {{ data.title }}
      </div>
    </template>
  </EwVueComponent>
</template>

<script setup>
import { ref } from 'vue'
import { EwVueComponent } from 'ew-vue-component'

const currentComponent = ref('ListItem')
</script>
```

## 事件透传

所有事件都会自动透传给目标组件：

```vue
<template>
  <EwVueComponent 
    :is="currentComponent"
    @click="handleClick"
    @input="handleInput"
    @change="handleChange"
    @submit="handleSubmit"
  />
</template>

<script setup>
import { ref } from 'vue'
import { EwVueComponent } from 'ew-vue-component'

const currentComponent = ref('input')

const handleClick = (event) => {
  console.log('点击事件:', event)
}

const handleInput = (event) => {
  console.log('输入事件:', event.target.value)
}

const handleChange = (event) => {
  console.log('变化事件:', event.target.value)
}

const handleSubmit = (event) => {
  console.log('提交事件:', event)
  event.preventDefault()
}
</script>
```

## 事件

### error

- **类型**: `(error: Error) => void`
- **描述**: 当组件渲染出错时触发

```vue
<template>
  <EwVueComponent 
    :is="currentComponent"
    @error="handleError"
  />
</template>

<script setup>
import { ref } from 'vue'
import { EwVueComponent } from 'ew-vue-component'

const currentComponent = ref('BrokenComponent')

const handleError = (error) => {
  console.error('组件错误:', error)
  // 可以在这里处理错误，如显示错误提示、上报错误等
}
</script>
```

### load / loaded

- **类型**: `load: (component: ComponentType) => void`、`loaded: (component: Component) => void`
- **描述**: 开始加载 / 加载完成时触发

### retry

- **类型**: `(attempt: number) => void`
- **描述**: 调度一次自动重试时触发，`attempt` 为当前第几次重试

## 实例方法

通过模板 ref 可以调用组件暴露的方法与状态：

```vue
<template>
  <EwVueComponent ref="dynamicRef" :is="asyncComponent" />
</template>

<script setup>
import { ref } from 'vue'

const dynamicRef = ref()

// 主动重新加载
const reload = () => dynamicRef.value?.reload()
// 读取状态
const check = () => ({
  loading: dynamicRef.value?.isLoading,
  error: dynamicRef.value?.error
})
</script>
```

| 名称 | 类型 | 说明 |
| --- | --- | --- |
| `reload` | `() => Promise<void>` | 重新加载当前组件 |
| `isLoading` | `boolean` | 是否处于加载中 |
| `error` | `Error \| null` | 当前错误 |
| `currentComponent` | `Component \| string \| null` | 当前解析后的组件 |

## 插件系统

EwVueComponent 支持插件扩展：

```vue
<template>
  <EwVueComponent 
    :is="currentComponent"
    :plugins="[logPlugin, performancePlugin]"
  />
</template>

<script setup>
import { ref } from 'vue'
import { EwVueComponent } from 'ew-vue-component'

const currentComponent = ref('div')

const logPlugin = {
  name: 'log',
  beforeRender(component, props) {
    console.log('渲染前:', component, props)
  }
}

const performancePlugin = {
  name: 'performance',
  beforeRender(component, props) {
    performance.mark('component-render-start')
  },
  afterRender(component, props) {
    performance.mark('component-render-end')
    performance.measure('component-render', 'component-render-start', 'component-render-end')
  }
}
</script>
```

## 类型定义

```typescript
interface EwVueComponentProps {
  is: string | Component | ComponentObject | (() => Promise<Component>)
  loading?: string | Component | ComponentObject
  fallback?: string | Component | ComponentObject
  errorComponent?: string | Component | ComponentObject
  delay?: number
  timeout?: number
  retry?: number
  retryDelay?: number | ((attempt: number) => number)
  cache?: boolean
  cacheKey?: string
  cacheTtl?: number
  plugins?: Plugin[]
  onErrorReport?: (error: Error, info: ErrorReportInfo) => void
}

interface EwVueComponentExpose {
  reload: () => Promise<void>
  isLoading: boolean
  error: Error | null
  currentComponent: Component | string | null
}

interface ComponentObject {
  render: () => VNode
  name?: string
  props?: Record<string, any>
  emits?: string[]
}

interface Plugin {
  name: string
  priority?: number
  beforeRender?: (component: any, props: any, context: PluginContext) => void
  afterRender?: (component: any, props: any, context: PluginContext) => void
  onError?: (error: Error, context: PluginContext) => void
  install?: (context: PluginContext) => void
  uninstall?: (context: PluginContext) => void
}

interface PluginContext {
  component: any
  data: Record<string, any>
  utils: {
    warn: (message: string) => void
    log: (message: string, data?: any) => void
  }
}
```

## Devtools 面板

开发期可以打开一个固定定位的面板，实时查看所有已挂载实例的组件名、状态（loading / error / ok）、加载耗时、重试次数与缓存命中次数，并可直接点击重试。

```javascript
import { enableDevtools, disableDevtools } from 'ew-vue-component'

// 只在开发环境启用
if (import.meta.env.DEV) {
  enableDevtools()
}

// 需要时关闭
// disableDevtools()
```

| 选项 | 类型 | 默认值 | 说明 |
| --- | --- | --- | --- |
| container | HTMLElement | document.body | 面板挂载容器 |
| visible | boolean | true | 初始是否展开 |

面板为纯 DOM 实现，不依赖 Vue 渲染器，也不参与生产逻辑；未调用 `enableDevtools()` 时组件侧没有额外开销。

## 注意事项

1. **组件类型**: `is` prop 支持多种组件类型，确保传入正确的类型
2. **错误处理**: 始终监听 `error` 事件并提供合适的降级方案
3. **性能考虑**: 合理使用缓存功能，避免不必要的组件重新渲染
4. **插件开发**: 插件应该遵循单一职责原则，避免副作用
5. **类型安全**: 使用 TypeScript 时，为组件和插件定义正确的类型

## 下一步

- 查看 [插件 API](/zh-CN/api/plugin) 了解插件系统
- 浏览 [工具函数 API](/zh-CN/api/utils) 了解可用的工具函数
- 参考 [最佳实践](/zh-CN/guide/best-practices) 学习使用技巧 