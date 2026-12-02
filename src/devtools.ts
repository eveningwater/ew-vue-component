import { setInstanceObserver } from './runtime'
import type { EwInstanceEvent, EwInstanceInfo } from './runtime'
import { t } from './utils'

export interface DevtoolsOptions {
  /** 面板挂载的容器，默认 document.body */
  container?: HTMLElement
  /** 初始是否展开，默认 true */
  visible?: boolean
}

const STYLE_ID = 'ew-vue-component-devtools-style'

const STYLE = `
.ew-devtools {
  position: fixed;
  right: 16px;
  bottom: 16px;
  z-index: 9999;
  width: 300px;
  max-height: 45vh;
  display: flex;
  flex-direction: column;
  background: #0f172a;
  color: #e2e8f0;
  border: 1px solid #334155;
  border-radius: 10px;
  box-shadow: 0 10px 30px rgba(15, 23, 42, 0.35);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  line-height: 1.5;
  overflow: hidden;
}
.ew-devtools-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  background: #1e293b;
  border-bottom: 1px solid #334155;
}
.ew-devtools-title { flex: 1; font-weight: 600; letter-spacing: 0.02em; }
.ew-devtools-count {
  min-width: 20px;
  padding: 0 6px;
  text-align: center;
  border-radius: 999px;
  background: #334155;
  color: #cbd5e1;
}
.ew-devtools-toggle {
  width: 20px;
  height: 20px;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: #cbd5e1;
  cursor: pointer;
  font-size: 14px;
  line-height: 1;
}
.ew-devtools-toggle:hover { background: #334155; }
.ew-devtools-list { overflow-y: auto; }
.ew-devtools-empty { padding: 12px 10px; color: #64748b; }
.ew-devtools-row {
  padding: 8px 10px;
  border-bottom: 1px solid #1e293b;
  border-left: 3px solid #22c55e;
}
.ew-devtools-row[data-status="loading"] { border-left-color: #f59e0b; }
.ew-devtools-row[data-status="error"] { border-left-color: #ef4444; background: rgba(239, 68, 68, 0.08); }
.ew-devtools-row-head { display: flex; align-items: center; gap: 6px; }
.ew-devtools-name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 600;
}
.ew-devtools-badge {
  padding: 0 6px;
  border-radius: 999px;
  background: rgba(34, 197, 94, 0.18);
  color: #86efac;
  font-size: 11px;
}
.ew-devtools-row[data-status="loading"] .ew-devtools-badge {
  background: rgba(245, 158, 11, 0.18);
  color: #fcd34d;
}
.ew-devtools-row[data-status="error"] .ew-devtools-badge {
  background: rgba(239, 68, 68, 0.18);
  color: #fca5a5;
}
.ew-devtools-meta { margin-top: 2px; color: #94a3b8; }
.ew-devtools-error {
  margin-top: 4px;
  color: #fca5a5;
  word-break: break-all;
}
.ew-devtools-btn {
  margin-top: 6px;
  padding: 2px 8px;
  border: 1px solid #475569;
  border-radius: 4px;
  background: #1e293b;
  color: #e2e8f0;
  font-size: 11px;
  cursor: pointer;
}
.ew-devtools-btn:hover { background: #334155; }
`

const instances = new Map<string, EwInstanceInfo>()

let host: HTMLElement | null = null
let listEl: HTMLElement | null = null
let countEl: HTMLElement | null = null
let toggleEl: HTMLButtonElement | null = null
let collapsed = false
let enabled = false

const ensureStyle = () => {
  if (document.getElementById(STYLE_ID)) return
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = STYLE
  document.head.appendChild(style)
}

const createRow = (info: EwInstanceInfo): HTMLElement => {
  const row = document.createElement('div')
  row.className = 'ew-devtools-row'
  row.dataset.status = info.status

  const head = document.createElement('div')
  head.className = 'ew-devtools-row-head'

  const name = document.createElement('span')
  name.className = 'ew-devtools-name'
  name.textContent = info.name

  const badge = document.createElement('span')
  badge.className = 'ew-devtools-badge'
  badge.textContent = info.status

  head.appendChild(name)
  head.appendChild(badge)
  row.appendChild(head)

  const meta = document.createElement('div')
  meta.className = 'ew-devtools-meta'
  meta.textContent = [
    info.loadTime != null ? `${info.loadTime.toFixed(1)}ms` : '—',
    `retry ${info.retries}`,
    `cache ${info.cacheHits}`
  ].join(' · ')
  row.appendChild(meta)

  if (info.error) {
    const err = document.createElement('div')
    err.className = 'ew-devtools-error'
    err.textContent = info.error
    row.appendChild(err)
  }

  const reload = document.createElement('button')
  reload.type = 'button'
  reload.className = 'ew-devtools-btn'
  reload.textContent = t('retry')
  reload.addEventListener('click', () => info.reload())
  row.appendChild(reload)

  return row
}

const render = () => {
  if (!listEl || !countEl || !toggleEl) return

  countEl.textContent = String(instances.size)
  toggleEl.textContent = collapsed ? '+' : '−'
  listEl.style.display = collapsed ? 'none' : ''

  listEl.textContent = ''
  if (instances.size === 0) {
    const empty = document.createElement('div')
    empty.className = 'ew-devtools-empty'
    empty.textContent = 'No mounted instance'
    listEl.appendChild(empty)
    return
  }

  for (const info of instances.values()) {
    listEl.appendChild(createRow(info))
  }
}

const onInstanceEvent = (event: EwInstanceEvent, info: EwInstanceInfo) => {
  if (event === 'unregister') {
    instances.delete(info.id)
  } else {
    instances.set(info.id, info)
  }
  render()
}

const createPanel = (container: HTMLElement) => {
  host = document.createElement('div')
  host.className = 'ew-devtools'

  const head = document.createElement('div')
  head.className = 'ew-devtools-head'

  const title = document.createElement('span')
  title.className = 'ew-devtools-title'
  title.textContent = 'EwVueComponent'

  countEl = document.createElement('span')
  countEl.className = 'ew-devtools-count'
  countEl.textContent = '0'

  toggleEl = document.createElement('button')
  toggleEl.type = 'button'
  toggleEl.className = 'ew-devtools-toggle'
  toggleEl.textContent = '−'
  toggleEl.addEventListener('click', () => {
    collapsed = !collapsed
    render()
  })

  head.appendChild(title)
  head.appendChild(countEl)
  head.appendChild(toggleEl)

  listEl = document.createElement('div')
  listEl.className = 'ew-devtools-list'

  host.appendChild(head)
  host.appendChild(listEl)
  container.appendChild(host)
}

const show = (visible: boolean) => {
  collapsed = !visible
  render()
}

/**
 * 打开开发期面板：列出所有已挂载的 EwVueComponent 实例及状态。
 * 仅在浏览器环境生效，不依赖 Vue 运行时。
 */
export const enableDevtools = (options: DevtoolsOptions = {}): void => {
  if (typeof document === 'undefined') return

  ensureStyle()

  if (!enabled) {
    createPanel(options.container || document.body)
    setInstanceObserver(onInstanceEvent)
    enabled = true
  }

  show(options.visible !== false)
}

/** 关闭面板并解除实例监听 */
export const disableDevtools = (): void => {
  setInstanceObserver(null)
  instances.clear()

  if (host && host.parentNode) {
    host.parentNode.removeChild(host)
  }

  host = null
  listEl = null
  countEl = null
  toggleEl = null
  collapsed = false
  enabled = false
}