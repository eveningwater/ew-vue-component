/**
 * ew-vue-component - Vue 3 动态组件库
 * (c) 2026 eveningwater
 * Released under the MIT License.
 */
import { defineComponent, shallowRef, ref, computed, onErrorCaptured, watch, onMounted, onUnmounted, h, resolveDynamicComponent } from 'vue';

const isDevelopment = () => {
    // 优先使用构建时注入的 true 变量
    {
        return true;
    }
};
// 基础工具函数
const isString = (val) => typeof val === "string";
const isObject = (val) => val !== null && typeof val === "object";
const isFunction = (val) => typeof val === "function";
const BADGE_STYLE = (from, to) => `background: linear-gradient(45deg, ${from} 0%, ${to} 100%); color: white; padding: 4px 8px; border-radius: 6px; font-weight: 600; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; box-shadow: 0 2px 4px rgba(0,0,0,0.1);`;
const WARN_BADGE = BADGE_STYLE('#667eea', '#764ba2');
const LOG_BADGE = BADGE_STYLE('#10b981', '#059669');
const ERROR_BADGE = BADGE_STYLE('#ef4444', '#dc2626');
const warn = (...msg) => {
    if (!isDevelopment())
        return;
    console.warn('%c[EwVueComponent]', WARN_BADGE, ...msg);
};
const log = (...msg) => {
    if (!isDevelopment())
        return;
    console.log('%c[EwVueComponent]', LOG_BADGE, ...msg);
};
const error = (...msg) => {
    if (!isDevelopment())
        return;
    console.error('%c[EwVueComponent]', ERROR_BADGE, ...msg);
};
// 组件验证函数
const isComponent = (value) => {
    if (!value)
        return false;
    if (isString(value))
        return true;
    if (isFunction(value))
        return true;
    return isObject(value) && (isFunction(value.render) ||
        isFunction(value.setup) ||
        isString(value.template));
};
const STRING_LITERAL_RE = /(['"`])(?:\\.|(?!\1)[^\\])*\1/g;
const COMMENT_RE = /\/\*[\s\S]*?\*\/|\/\/[^\n]*/g;
/**
 * 去掉源码中的注释与字符串字面量，避免注释/字符串里出现的关键字造成误判
 */
const stripLiterals = (source) => source.replace(COMMENT_RE, '').replace(STRING_LITERAL_RE, '""');
/**
 * 判断是否为异步组件（loader 函数或 defineAsyncComponent 的产物）
 * 注意：这里只做静态判断，真正的异步解析在组件内部完成
 */
const isAsyncComponent = (value) => {
    if (!value)
        return false;
    // defineAsyncComponent 返回的对象带 __asyncLoader
    if (isObject(value)) {
        return isFunction(value.__asyncLoader);
    }
    if (!isFunction(value))
        return false;
    if (isFunction(value.__asyncLoader))
        return true;
    if (value.constructor && value.constructor.name === 'AsyncFunction')
        return true;
    const source = stripLiterals(value.toString());
    return /\bimport\s*\(/.test(source) || /\bPromise\b/.test(source);
};
const isComponentObject = (value) => {
    return isObject(value) &&
        (isFunction(value.render) || isFunction(value.setup));
};
const validateComponent = (component) => {
    if (!component) {
        warn('组件不能为 null 或 undefined');
        return false;
    }
    if (isString(component)) {
        // 验证是否为有效的 HTML 标签名或自定义组件名
        return /^[a-zA-Z][a-zA-Z0-9-]*$/.test(component);
    }
    if (isFunction(component)) {
        return true; // 函数组件或异步组件
    }
    if (isComponentObject(component)) {
        return true;
    }
    warn('无效的组件类型:', typeof component);
    return false;
};
// 组件创建函数
const createComponent = (options) => {
    return {
        name: options.name || 'AnonymousComponent',
        props: options.props,
        render: options.render,
        setup: options.setup
    };
};
const withTimeout = (task, timeout, name = 'component') => {
    if (!timeout || timeout <= 0)
        return task;
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            reject(new Error(`${name} load timeout after ${timeout}ms`));
        }, timeout);
        task.then(resolve, reject).finally(() => clearTimeout(timer));
    });
};
const createAsyncComponent = (loader, options = {}) => {
    return async () => {
        try {
            if (options.delay) {
                await new Promise(resolve => setTimeout(resolve, options.delay));
            }
            const component = await withTimeout(loader(), options.timeout || 0);
            return component;
        }
        catch (error) {
            if (options.onError) {
                options.onError(error);
            }
            throw error;
        }
    };
};
/**
 * 为组件生成稳定的缓存 key。
 * 对象/函数组件用 WeakMap 分配唯一 id，避免 JSON.stringify 造成的 key 冲突与循环引用报错。
 */
let componentUid = 0;
const componentIdMap = new WeakMap();
const getComponentKey = (component) => {
    if (isString(component))
        return `str:${component}`;
    if (isObject(component) || isFunction(component)) {
        const target = component;
        let id = componentIdMap.get(target);
        if (!id) {
            id = `obj:${++componentUid}`;
            componentIdMap.set(target, id);
        }
        return id;
    }
    return `val:${String(component)}`;
};
// 缓存管理器（惰性清理，不创建任何定时器）
const createCache = (options = {}) => {
    const store = new Map();
    const { maxSize = 100, ttl = 300000, onEvict } = options;
    const isExpired = (item) => ttl > 0 && Date.now() - item.timestamp > ttl;
    const remove = (key) => {
        const item = store.get(key);
        if (!item)
            return false;
        store.delete(key);
        if (onEvict)
            onEvict(key, item.value);
        return true;
    };
    // 惰性清理：只在读写时检查过期项，避免为每个缓存实例维护定时器
    const cleanup = () => {
        if (!ttl)
            return;
        for (const [key, item] of store) {
            if (isExpired(item))
                remove(key);
        }
    };
    // LRU 清理：移除最久未访问的项
    const evictLRU = () => {
        if (store.size < maxSize)
            return;
        let lruKey = null;
        let lruAccess = Infinity;
        let lruCount = Infinity;
        for (const [key, item] of store) {
            if (item.lastAccess < lruAccess ||
                (item.lastAccess === lruAccess && item.accessCount < lruCount)) {
                lruKey = key;
                lruAccess = item.lastAccess;
                lruCount = item.accessCount;
            }
        }
        if (lruKey)
            remove(lruKey);
    };
    return {
        set(key, value) {
            cleanup();
            evictLRU();
            store.set(key, {
                value,
                timestamp: Date.now(),
                accessCount: 1,
                lastAccess: Date.now()
            });
        },
        get(key) {
            const item = store.get(key);
            if (!item)
                return undefined;
            if (isExpired(item)) {
                remove(key);
                return undefined;
            }
            item.accessCount++;
            item.lastAccess = Date.now();
            return item.value;
        },
        has(key) {
            const item = store.get(key);
            if (!item)
                return false;
            if (isExpired(item)) {
                remove(key);
                return false;
            }
            return true;
        },
        delete(key) {
            return remove(key);
        },
        clear() {
            if (onEvict) {
                for (const [key, item] of store) {
                    onEvict(key, item.value);
                }
            }
            store.clear();
        },
        destroy() {
            store.clear();
        },
        size() {
            cleanup();
            return store.size;
        },
        keys() {
            cleanup();
            return Array.from(store.keys());
        },
        values() {
            cleanup();
            return Array.from(store.values()).map(item => item.value);
        },
        entries() {
            cleanup();
            return Array.from(store.entries()).map(([key, item]) => [key, item.value]);
        }
    };
};
// 插件创建函数
const createPlugin = (options) => {
    return {
        name: options.name,
        priority: options.priority ?? 0,
        beforeRender: options.beforeRender,
        afterRender: options.afterRender,
        onError: options.onError,
        install: options.install,
        uninstall: options.uninstall
    };
};
// 插件管理器
const createPluginManager = () => {
    const plugins = new Map();
    return {
        register(name, plugin) {
            plugins.set(name, plugin);
        },
        get(name) {
            return plugins.get(name);
        },
        has(name) {
            return plugins.has(name);
        },
        unregister(name) {
            return plugins.delete(name);
        },
        create(config) {
            return Object.entries(config).map(([name]) => {
                const plugin = plugins.get(name);
                if (!plugin) {
                    throw new Error(`Plugin "${name}" not found`);
                }
                return plugin;
            });
        },
        list() {
            return Array.from(plugins.keys());
        },
        clear() {
            plugins.clear();
        }
    };
};
// 性能监控器
const createPerformanceMonitor = (options = {}) => {
    const { enabled = true, threshold = 100, onSlowRender, onError } = options;
    const records = [];
    const startTimes = new Map();
    const now = () => typeof performance !== 'undefined' && typeof performance.now === 'function'
        ? performance.now()
        : Date.now();
    return {
        start(name) {
            if (!enabled)
                return;
            try {
                if (typeof performance !== 'undefined' && performance.mark) {
                    performance.mark(`${name}-start`);
                }
                startTimes.set(name, { time: now(), mark: `${name}-start` });
            }
            catch (err) {
                if (onError)
                    onError(err);
            }
        },
        end(name) {
            if (!enabled)
                return 0;
            try {
                const start = startTimes.get(name);
                if (!start)
                    return 0;
                const endTime = now();
                const duration = endTime - start.time;
                startTimes.delete(name);
                if (typeof performance !== 'undefined' && performance.mark) {
                    performance.mark(`${name}-end`);
                    try {
                        performance.measure(name, `${name}-start`, `${name}-end`);
                    }
                    catch {
                        // 标记缺失时忽略，measure 只是附加信息
                    }
                }
                records.push({ name, startTime: start.time, endTime, duration });
                if (duration > threshold && onSlowRender) {
                    onSlowRender(duration, name);
                }
                return duration;
            }
            catch (err) {
                if (onError)
                    onError(err);
                return 0;
            }
        },
        measure(name, startName, endName) {
            if (!enabled)
                return null;
            try {
                const start = startTimes.get(startName);
                const end = startTimes.get(endName);
                const measure = typeof performance !== 'undefined' && performance.measure
                    ? performance.measure(name, start?.mark ?? startName, end?.mark ?? endName)
                    : null;
                const record = {
                    name,
                    startTime: measure?.startTime ?? start?.time ?? 0,
                    endTime: measure ? measure.startTime + measure.duration : (end?.time ?? 0),
                    duration: measure?.duration ?? ((end?.time ?? 0) - (start?.time ?? 0))
                };
                records.push(record);
                return record;
            }
            catch (err) {
                if (onError)
                    onError(err);
                return null;
            }
        },
        getMeasures() {
            return [...records];
        },
        clear() {
            records.length = 0;
            startTimes.clear();
            try {
                if (typeof performance !== 'undefined') {
                    if (performance.clearMarks)
                        performance.clearMarks();
                    if (performance.clearMeasures)
                        performance.clearMeasures();
                }
            }
            catch (err) {
                if (onError)
                    onError(err);
            }
        }
    };
};
// 错误类型枚举
var ComponentErrorType;
(function (ComponentErrorType) {
    ComponentErrorType["LOAD_ERROR"] = "LOAD_ERROR";
    ComponentErrorType["RENDER_ERROR"] = "RENDER_ERROR";
    ComponentErrorType["VALIDATION_ERROR"] = "VALIDATION_ERROR";
    ComponentErrorType["TIMEOUT_ERROR"] = "TIMEOUT_ERROR";
    ComponentErrorType["NETWORK_ERROR"] = "NETWORK_ERROR";
    ComponentErrorType["UNKNOWN_ERROR"] = "UNKNOWN_ERROR";
})(ComponentErrorType || (ComponentErrorType = {}));
// 增强的错误类
class ComponentError extends Error {
    constructor(message, type = ComponentErrorType.UNKNOWN_ERROR, component, retryCount = 0) {
        super(message);
        this.name = 'ComponentError';
        this.type = type;
        this.component = component;
        this.timestamp = Date.now();
        this.retryCount = retryCount;
    }
}
// 错误分类函数
const classifyError = (err) => {
    if (err instanceof ComponentError)
        return err.type;
    const message = err.message.toLowerCase();
    if (message.includes('timeout') || message.includes('超时')) {
        return ComponentErrorType.TIMEOUT_ERROR;
    }
    if (message.includes('network') || message.includes('fetch') || message.includes('网络')) {
        return ComponentErrorType.NETWORK_ERROR;
    }
    if (message.includes('invalid') || message.includes('无效') || message.includes('validation')) {
        return ComponentErrorType.VALIDATION_ERROR;
    }
    if (message.includes('render') || message.includes('渲染')) {
        return ComponentErrorType.RENDER_ERROR;
    }
    if (message.includes('load') || message.includes('import') || message.includes('加载')) {
        return ComponentErrorType.LOAD_ERROR;
    }
    return ComponentErrorType.UNKNOWN_ERROR;
};
const messages = {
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
};
let currentLocale = 'zh-CN';
/** 切换内置提示文案的语言，默认 zh-CN */
const setLocale = (locale) => {
    currentLocale = locale;
};
/** 获取当前语言 */
const getLocale = () => currentLocale;
/** 覆盖或扩展某个语言的内置文案 */
const setMessages = (locale, partial) => {
    messages[locale] = {
        ...messages[locale],
        ...partial,
        errors: { ...messages[locale].errors, ...(partial.errors || {}) }
    };
};
/** 读取内置 UI 文案 */
const t = (key) => messages[currentLocale][key];
/** 读取指定错误类型对应的用户提示 */
const getErrorMessage = (type) => messages[currentLocale].errors[type] ||
    messages[currentLocale].errors[ComponentErrorType.UNKNOWN_ERROR];
// 错误处理函数
const handleComponentError = (err, component, options = {}) => {
    const { showUserMessage = true, retryCount = 0, maxRetries = 3, onReport } = options;
    // 创建增强的错误对象
    const errorType = classifyError(err);
    const componentError = err instanceof ComponentError ? err : new ComponentError(err.message, errorType, component, retryCount);
    // 记录错误（根据错误类型使用不同的日志级别）
    if (errorType === ComponentErrorType.VALIDATION_ERROR) {
        warn('组件验证错误:', componentError.message);
    }
    else if (errorType === ComponentErrorType.NETWORK_ERROR) {
        error('网络错误:', componentError.message);
    }
    else {
        warn('组件错误:', componentError.message);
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
            });
        }
        catch (reportError) {
            warn('错误上报适配器执行失败:', reportError);
        }
    }
    // 显示用户友好的错误消息（仅开发环境提示，UI 由组件本身渲染）
    if (showUserMessage && isDevelopment()) {
        warn(getErrorMessage(errorType));
    }
    // 智能重试提示（实际重试调度由组件负责）
    const shouldRetry = (retryCount < maxRetries &&
        errorType !== ComponentErrorType.VALIDATION_ERROR // 验证错误不重试
    );
    if (shouldRetry && isDevelopment()) {
        const retryDelay = Math.min(1000 * Math.pow(2, retryCount), 10000); // 指数退避，最大10秒
        log(`${retryCount + 1}/${maxRetries} 次重试，${retryDelay}ms 后执行`);
    }
    return componentError;
};
// 默认插件
const logPlugin = createPlugin({
    name: 'log',
    beforeRender(component, props, context) {
        const componentName = getComponentName(component);
        context.utils.log(`开始渲染组件: ${componentName}`, {
            component,
            props: Object.keys(props || {})
        });
    },
    afterRender(component, _props, context) {
        const componentName = getComponentName(component);
        context.utils.log(`组件渲染完成: ${componentName}`);
    },
    onError(err, context) {
        context.utils.warn(`组件渲染错误: ${err.message}`);
    }
});
// 获取组件名称的辅助函数
const getComponentName = (component) => {
    if (!component)
        return 'Unknown';
    // 如果是字符串，直接返回
    if (typeof component === 'string')
        return component;
    // 如果有 name 属性且不为空
    if (component.name && component.name !== 'default')
        return component.name;
    // 如果有 __name 属性（Vue SFC 编译后的名称）
    if (component.__name)
        return component.__name;
    // 如果有 displayName 属性（React风格的名称）
    if (component.displayName)
        return component.displayName;
    // 如果是函数，尝试获取函数名
    if (typeof component === 'function') {
        // 对于异步组件，尝试从函数字符串中提取文件名
        const funcStr = component.toString();
        const importMatch = funcStr.match(/import\(['"`]([^'"`]+)['"`]\)/);
        if (importMatch) {
            const path = importMatch[1];
            const fileName = path.split('/').pop()?.replace(/\.(vue|js|ts)$/, '');
            if (fileName)
                return fileName;
        }
        if (component.name && component.name !== 'anonymous')
            return component.name;
        return 'AsyncComponent';
    }
    // 如果是对象，尝试获取构造函数名
    if (typeof component === 'object') {
        if (component.constructor && component.constructor.name && component.constructor.name !== 'Object') {
            return component.constructor.name;
        }
        return 'Component';
    }
    return 'Unknown';
};
const performancePlugin = createPlugin({
    name: 'performance',
    beforeRender(component, props, context) {
        const componentName = getComponentName(component);
        const markId = `render-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
        // 保存标记ID到context中，确保afterRender能找到对应的标记
        context.data.performanceMarkId = markId;
        context.data.componentName = componentName;
        // 兼容性检查
        if (typeof performance !== 'undefined' && performance.mark) {
            try {
                performance.mark(`${markId}-start`);
            }
            catch (err) {
                // 如果performance.mark失败，使用fallback
                context.data.fallbackStartTime = Date.now();
            }
        }
        else {
            // Performance API 不可用时的fallback
            context.data.fallbackStartTime = Date.now();
        }
        context.data.renderStartTime = typeof performance !== 'undefined' && performance.now
            ? performance.now()
            : Date.now();
    },
    afterRender(component, _props, context) {
        const endTime = typeof performance !== 'undefined' && performance.now
            ? performance.now()
            : Date.now();
        const startTime = context.data.renderStartTime || context.data.fallbackStartTime;
        const markId = context.data.performanceMarkId;
        const componentName = context.data.componentName || getComponentName(component);
        if (startTime) {
            const duration = endTime - startTime;
            // 尝试使用 Performance API
            if (typeof performance !== 'undefined' && performance.mark && performance.measure) {
                try {
                    performance.mark(`${markId}-end`);
                    performance.measure(`render-${componentName}`, `${markId}-start`, `${markId}-end`);
                }
                catch (err) {
                    // Performance API 失败时静默处理
                    context.utils.log(`组件渲染耗时: ${duration.toFixed(2)}ms (fallback)`);
                    return;
                }
            }
            context.utils.log(`组件渲染耗时: ${duration.toFixed(2)}ms`);
            // 性能警告阈值
            if (duration > 16.67) { // 60fps = 16.67ms per frame
                context.utils.warn(`组件渲染较慢: ${componentName} (${duration.toFixed(2)}ms)`);
            }
        }
    }
});
const errorPlugin = createPlugin({
    name: 'error-handler',
    onError(err, context) {
        error('组件错误:', err.message, err.stack, context.component);
    }
});

var utils = /*#__PURE__*/Object.freeze({
    __proto__: null,
    ComponentError: ComponentError,
    get ComponentErrorType () { return ComponentErrorType; },
    createAsyncComponent: createAsyncComponent,
    createCache: createCache,
    createComponent: createComponent,
    createPerformanceMonitor: createPerformanceMonitor,
    createPlugin: createPlugin,
    createPluginManager: createPluginManager,
    error: error,
    errorPlugin: errorPlugin,
    getComponentKey: getComponentKey,
    getComponentName: getComponentName,
    getLocale: getLocale,
    handleComponentError: handleComponentError,
    isAsyncComponent: isAsyncComponent,
    isComponent: isComponent,
    isComponentObject: isComponentObject,
    isDevelopment: isDevelopment,
    isFunction: isFunction,
    isObject: isObject,
    isString: isString,
    log: log,
    logPlugin: logPlugin,
    performancePlugin: performancePlugin,
    setLocale: setLocale,
    setMessages: setMessages,
    t: t,
    validateComponent: validateComponent,
    warn: warn
});

const runtime = {
    cache: null,
    plugins: null,
    performance: null
};
/** 由 global.ts 在模块初始化时注入全局实例 */
const setRuntime = (options) => {
    Object.assign(runtime, options);
};
const getRuntime = () => runtime;
let instanceObserver = null;
const setInstanceObserver = (observer) => {
    instanceObserver = observer;
};
const getInstanceObserver = () => instanceObserver;
const notifyInstance = (event, info) => {
    if (instanceObserver)
        instanceObserver(event, info);
};

// 组件实例序号，用于区分性能标记，避免多实例互相覆盖
let instanceSeed = 0;
var EwVueComponent = defineComponent({
    name: "EwVueComponent",
    props: {
        is: {
            type: [String, Object, Function],
            required: true,
            validator: (value) => {
                if (!value) {
                    warn('Component cannot be empty!');
                    return false;
                }
                return true;
            }
        },
        loading: {
            type: [String, Object, Function],
            default: null
        },
        fallback: {
            type: [String, Object, Function],
            default: null
        },
        errorComponent: {
            type: [String, Object, Function],
            default: null
        },
        delay: {
            type: Number,
            default: 0
        },
        timeout: {
            type: Number,
            default: 0
        },
        retry: {
            type: Number,
            default: 3
        },
        retryDelay: {
            type: [Number, Function],
            default: 1000
        },
        cache: {
            type: Boolean,
            default: false
        },
        cacheKey: {
            type: String,
            default: ''
        },
        cacheTtl: {
            type: Number,
            default: 300000 // 5分钟
        },
        plugins: {
            type: Array,
            default: () => []
        },
        onErrorReport: {
            type: Function,
            default: null
        }
    },
    emits: {
        error: (_err) => true,
        load: (_component) => true,
        loaded: (_component) => true,
        retry: (_attempt) => true
    },
    setup(props, { emit, slots, attrs, expose }) {
        const instanceId = `ew-${++instanceSeed}`;
        const currentComponent = shallowRef(null);
        const isLoading = ref(false);
        const errorState = shallowRef(null);
        const retryCount = ref(0);
        let loadToken = 0;
        let retryTimer = null;
        let delayTimer = null;
        let unmounted = false;
        let lastLoadTime = null;
        let cacheHits = 0;
        // 本地缓存（实例卸载时销毁）
        let localCache = createCache({
            maxSize: 50,
            ttl: props.cacheTtl
        });
        // 插件上下文
        const pluginContext = {
            component: null,
            data: {},
            utils: {
                warn,
                log
            }
        };
        // 把当前状态同步给 devtools（未启用时 runtime 中的 observer 为空，直接返回）
        const snapshot = () => ({
            id: instanceId,
            name: getComponentName(props.is),
            status: errorState.value ? 'error' : isLoading.value ? 'loading' : 'ok',
            loadTime: lastLoadTime,
            retries: retryCount.value,
            cacheHits,
            error: errorState.value ? errorState.value.message : null,
            reload: () => { void runLoad(props.is); }
        });
        const emitInstance = (event = 'update') => {
            // 未启用 devtools 时完全跳过快照构建
            if (!getInstanceObserver())
                return;
            notifyInstance(event, snapshot());
        };
        // 合并全局插件与组件级插件，同名时组件级优先，priority 大的先执行
        const activePlugins = computed(() => {
            const merged = new Map();
            const manager = getRuntime().plugins;
            if (manager) {
                for (const name of manager.list()) {
                    const plugin = manager.get(name);
                    if (plugin)
                        merged.set(name, plugin);
                }
            }
            for (const plugin of props.plugins || []) {
                if (plugin)
                    merged.set(plugin.name, plugin);
            }
            return Array.from(merged.values())
                .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
        });
        // 执行插件钩子，context 只追加一次，与插件签名保持一致
        const callPlugins = (hook, ...args) => {
            for (const plugin of activePlugins.value) {
                const hookFn = plugin[hook];
                if (!hookFn)
                    continue;
                try {
                    hookFn(...args, pluginContext);
                }
                catch (err) {
                    warn(`插件 ${plugin.name} 的 ${hook} 钩子执行失败:`, err);
                }
            }
        };
        const clearRetryTimer = () => {
            if (retryTimer) {
                clearTimeout(retryTimer);
                retryTimer = null;
            }
        };
        const clearDelayTimer = () => {
            if (delayTimer) {
                clearTimeout(delayTimer);
                delayTimer = null;
            }
        };
        // 带默认值的配置，避免可选 prop 的 undefined 分支
        const retryLimit = () => props.retry ?? 3;
        const timeoutLimit = () => props.timeout ?? 0;
        const delayBeforeLoading = () => props.delay ?? 0;
        const resolveCacheKey = (component) => props.cacheKey || getComponentKey(component);
        const retryDelayOf = (attempt) => {
            const base = typeof props.retryDelay === 'function'
                ? props.retryDelay(attempt)
                : (props.retryDelay ?? 1000);
            return Math.min(Math.max(base, 0) * Math.pow(2, Math.max(attempt - 1, 0)), 10000);
        };
        // 失败处理：统一错误态、插件钩子、事件、上报与重试调度
        const handleFailure = (err, component) => {
            if (unmounted)
                return;
            const errorObj = err instanceof Error ? err : new Error(String(err));
            errorState.value = errorObj;
            retryCount.value += 1;
            isLoading.value = false;
            clearDelayTimer();
            callPlugins('onError', errorObj);
            const componentError = handleComponentError(errorObj, component, {
                showUserMessage: true,
                retryCount: retryCount.value,
                maxRetries: retryLimit(),
                onReport: props.onErrorReport || undefined
            });
            emit('error', componentError);
            emitInstance();
            if (retryCount.value >= retryLimit())
                return;
            const delay = retryDelayOf(retryCount.value);
            log(`自动重试加载组件 (${retryCount.value}/${retryLimit()})`);
            emit('retry', retryCount.value);
            clearRetryTimer();
            retryTimer = setTimeout(() => {
                retryTimer = null;
                if (unmounted)
                    return;
                runLoad(component);
            }, delay);
        };
        // 成功提交：清错误态、写缓存、执行 afterRender
        const commitComponent = (component, resolved, cacheKey) => {
            const duration = getRuntime().performance?.end(`load-${instanceId}-${cacheKey}`) ?? 0;
            lastLoadTime = duration > 0 ? duration : null;
            if (props.cache) {
                localCache.set(cacheKey, resolved);
                getRuntime().cache?.set(cacheKey, resolved);
            }
            currentComponent.value = resolved;
            errorState.value = null;
            retryCount.value = 0;
            isLoading.value = false;
            clearDelayTimer();
            callPlugins('afterRender', resolved, attrs);
            emit('loaded', resolved);
            emitInstance();
        };
        // 同步组件解析
        const loadComponentSync = (component, cacheKey) => {
            if (isString(component)) {
                // 字符串交给 Vue 解析（原生标签或已注册组件），与 <component :is> 行为一致
                commitComponent(component, component, cacheKey);
                return;
            }
            if (isObject(component)) {
                const candidate = component;
                const valid = isFunction(candidate.render) ||
                    isFunction(candidate.setup) ||
                    isString(candidate.template) ||
                    isFunction(candidate.__asyncLoader);
                if (!valid) {
                    throw new Error('无效的组件类型');
                }
                commitComponent(component, candidate, cacheKey);
                return;
            }
            if (isFunction(component)) {
                commitComponent(component, component, cacheKey);
                return;
            }
            throw new Error('无效的组件类型');
        };
        // 异步组件解析
        const loadComponentAsync = async (component, cacheKey, token) => {
            const loader = isFunction(component)
                ? component
                : component.__asyncLoader;
            const baseTask = loader();
            const timeout = timeoutLimit();
            let task = baseTask;
            if (timeout > 0) {
                task = new Promise((resolve, reject) => {
                    const timer = setTimeout(() => reject(new Error(`组件加载超时(${timeout}ms)`)), timeout);
                    baseTask.then((value) => { clearTimeout(timer); resolve(value); }, (err) => { clearTimeout(timer); reject(err); });
                });
            }
            const resolved = await task;
            // 竞态保护：只有最后一次加载的结果才会被采用
            if (token !== loadToken || unmounted)
                return;
            if (!resolved) {
                throw new Error('无效的组件类型');
            }
            commitComponent(component, resolved, cacheKey);
        };
        // 统一加载入口
        async function runLoad(component) {
            if (!component || unmounted)
                return;
            clearRetryTimer();
            clearDelayTimer();
            const token = ++loadToken;
            const cacheKey = resolveCacheKey(component);
            errorState.value = null;
            emitInstance();
            // 缓存命中：先清错误态，避免一次失败后永远停留在错误 UI
            if (props.cache) {
                const cached = localCache.get(cacheKey) ?? getRuntime().cache?.get(cacheKey);
                if (cached !== undefined && cached !== null) {
                    log(`从缓存加载组件: ${cacheKey}`);
                    cacheHits += 1;
                    currentComponent.value = cached;
                    isLoading.value = false;
                    retryCount.value = 0;
                    callPlugins('afterRender', cached, attrs);
                    emitInstance();
                    return;
                }
            }
            pluginContext.component = component;
            callPlugins('beforeRender', component, attrs);
            getRuntime().performance?.start(`load-${instanceId}-${cacheKey}`);
            emit('load', component);
            if (isAsyncComponent(component)) {
                // 立即进入加载态（delay 只影响 UI 展示时机）
                const delay = delayBeforeLoading();
                if (delay > 0) {
                    delayTimer = setTimeout(() => {
                        delayTimer = null;
                        if (token === loadToken && !unmounted) {
                            isLoading.value = true;
                            emitInstance();
                        }
                    }, delay);
                }
                else {
                    isLoading.value = true;
                    emitInstance();
                }
                try {
                    await loadComponentAsync(component, cacheKey, token);
                }
                catch (err) {
                    if (token !== loadToken || unmounted)
                        return;
                    handleFailure(err, component);
                }
                return;
            }
            try {
                loadComponentSync(component, cacheKey);
            }
            catch (err) {
                handleFailure(err, component);
            }
        }
        // 渲染子组件时的错误捕获（错误边界）
        onErrorCaptured((err) => {
            error('Component error captured:', String(err));
            handleFailure(err, props.is);
            return false; // 阻止错误继续向上传播
        });
        // 渲染组件
        const renderComponent = () => {
            // 显示加载状态
            if (isLoading.value) {
                const loadingComponent = props.loading || props.fallback;
                if (loadingComponent) {
                    return h(loadingComponent, attrs, slots);
                }
                return h('div', { class: 'ew-vue-component-loading' }, t('loading'));
            }
            // 显示错误状态
            if (errorState.value) {
                if (props.errorComponent) {
                    return h(props.errorComponent, {
                        error: errorState.value,
                        retry: () => runLoad(props.is)
                    }, slots);
                }
                // 如果有默认插槽，则回退到默认插槽内容
                if (slots.default) {
                    return h('div', { class: 'ew-vue-component-fallback' }, slots.default());
                }
                // 否则显示错误UI
                return h('div', {
                    class: 'ew-vue-component-error',
                    onClick: () => runLoad(props.is)
                }, [
                    h('div', t('loadError')),
                    h('button', { class: 'ew-vue-component-retry-btn' }, t('retry'))
                ]);
            }
            // 渲染当前组件
            if (currentComponent.value) {
                // 字符串交给 Vue 解析，兼容原生标签与全局注册组件
                const target = isString(currentComponent.value)
                    ? resolveDynamicComponent(currentComponent.value)
                    : currentComponent.value;
                return h(target, attrs, slots);
            }
            return null;
        };
        // 监听组件变化
        watch(() => props.is, async (newComponent) => {
            if (newComponent !== currentComponent.value) {
                await runLoad(newComponent);
            }
        }, { immediate: true });
        // 缓存配置变化时重建本地缓存并重新加载
        watch(() => props.cacheTtl, (ttl) => {
            localCache.destroy();
            localCache = createCache({ maxSize: 50, ttl });
            if (props.is)
                runLoad(props.is);
        });
        watch([() => props.cache, () => props.cacheKey], () => {
            if (props.is)
                runLoad(props.is);
        });
        // 生命周期钩子
        onMounted(() => {
            log('EwVueComponent 已挂载');
            emitInstance('register');
        });
        onUnmounted(() => {
            log('EwVueComponent 已卸载');
            emitInstance('unregister');
            unmounted = true;
            loadToken++;
            clearRetryTimer();
            clearDelayTimer();
            localCache.destroy();
        });
        // 暴露给父组件的方法与状态
        expose({
            reload: () => runLoad(props.is),
            isLoading,
            error: errorState,
            currentComponent
        });
        return () => renderComponent();
    }
});

// ---------------------------------------------------------------------------
// 全局单例：缓存 / 插件管理器 / 性能监控器
// 只在主入口（src/index.ts）引入；core 入口不引入本模块，
// 因此 core 产物不包含全局缓存、默认插件与性能监控。
// ---------------------------------------------------------------------------
const globalCache = createCache({
    maxSize: 200,
    ttl: 300000, // 5分钟
    onEvict: (key) => {
        log(`缓存项已过期: ${key}`);
    }
});
const globalPluginManager = createPluginManager();
globalPluginManager.register('log', logPlugin);
globalPluginManager.register('performance', performancePlugin);
globalPluginManager.register('error-handler', errorPlugin);
const globalPerformanceMonitor = createPerformanceMonitor({
    enabled: true,
    threshold: 100,
    onSlowRender: (duration, component) => {
        warn(`组件渲染较慢: ${component} (${duration.toFixed(2)}ms)`);
    }
});
setRuntime({
    cache: globalCache,
    plugins: globalPluginManager,
    performance: globalPerformanceMonitor
});
const destroyGlobalResources = () => {
    globalCache.destroy();
    globalPerformanceMonitor.clear();
};

const createContext = () => ({
    component: null,
    data: {},
    utils: {
        warn,
        log
    }
});
// 插件安装函数：注册到全局唯一的插件管理器，组件渲染时会真正执行
const installPlugin = (_app, plugin) => {
    globalPluginManager.register(plugin.name, plugin);
    if (plugin.install) {
        plugin.install(createContext());
    }
    log(`插件 ${plugin.name} 已安装`);
};
// 插件卸载函数
const uninstallPlugin = (_app, pluginName) => {
    const plugin = globalPluginManager.get(pluginName);
    if (plugin && plugin.uninstall) {
        plugin.uninstall(createContext());
    }
    globalPluginManager.unregister(pluginName);
    log(`插件 ${pluginName} 已卸载`);
};
// 获取插件管理器（与组件共用同一个实例）
const getPluginManager = () => {
    return globalPluginManager;
};
// 创建插件
const createCustomPlugin = (options) => {
    return createPlugin(options);
};

var plugin = /*#__PURE__*/Object.freeze({
    __proto__: null,
    createCustomPlugin: createCustomPlugin,
    errorPlugin: errorPlugin,
    getPluginManager: getPluginManager,
    installPlugin: installPlugin,
    logPlugin: logPlugin,
    performancePlugin: performancePlugin,
    uninstallPlugin: uninstallPlugin
});

const STYLE_ID = 'ew-vue-component-devtools-style';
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
`;
const instances = new Map();
let host = null;
let listEl = null;
let countEl = null;
let toggleEl = null;
let collapsed = false;
let enabled = false;
const ensureStyle = () => {
    if (document.getElementById(STYLE_ID))
        return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = STYLE;
    document.head.appendChild(style);
};
const createRow = (info) => {
    const row = document.createElement('div');
    row.className = 'ew-devtools-row';
    row.dataset.status = info.status;
    const head = document.createElement('div');
    head.className = 'ew-devtools-row-head';
    const name = document.createElement('span');
    name.className = 'ew-devtools-name';
    name.textContent = info.name;
    const badge = document.createElement('span');
    badge.className = 'ew-devtools-badge';
    badge.textContent = info.status;
    head.appendChild(name);
    head.appendChild(badge);
    row.appendChild(head);
    const meta = document.createElement('div');
    meta.className = 'ew-devtools-meta';
    meta.textContent = [
        info.loadTime != null ? `${info.loadTime.toFixed(1)}ms` : '—',
        `retry ${info.retries}`,
        `cache ${info.cacheHits}`
    ].join(' · ');
    row.appendChild(meta);
    if (info.error) {
        const err = document.createElement('div');
        err.className = 'ew-devtools-error';
        err.textContent = info.error;
        row.appendChild(err);
    }
    const reload = document.createElement('button');
    reload.type = 'button';
    reload.className = 'ew-devtools-btn';
    reload.textContent = t('retry');
    reload.addEventListener('click', () => info.reload());
    row.appendChild(reload);
    return row;
};
const render = () => {
    if (!listEl || !countEl || !toggleEl)
        return;
    countEl.textContent = String(instances.size);
    toggleEl.textContent = collapsed ? '+' : '−';
    listEl.style.display = collapsed ? 'none' : '';
    listEl.textContent = '';
    if (instances.size === 0) {
        const empty = document.createElement('div');
        empty.className = 'ew-devtools-empty';
        empty.textContent = 'No mounted instance';
        listEl.appendChild(empty);
        return;
    }
    for (const info of instances.values()) {
        listEl.appendChild(createRow(info));
    }
};
const onInstanceEvent = (event, info) => {
    if (event === 'unregister') {
        instances.delete(info.id);
    }
    else {
        instances.set(info.id, info);
    }
    render();
};
const createPanel = (container) => {
    host = document.createElement('div');
    host.className = 'ew-devtools';
    const head = document.createElement('div');
    head.className = 'ew-devtools-head';
    const title = document.createElement('span');
    title.className = 'ew-devtools-title';
    title.textContent = 'EwVueComponent';
    countEl = document.createElement('span');
    countEl.className = 'ew-devtools-count';
    countEl.textContent = '0';
    toggleEl = document.createElement('button');
    toggleEl.type = 'button';
    toggleEl.className = 'ew-devtools-toggle';
    toggleEl.textContent = '−';
    toggleEl.addEventListener('click', () => {
        collapsed = !collapsed;
        render();
    });
    head.appendChild(title);
    head.appendChild(countEl);
    head.appendChild(toggleEl);
    listEl = document.createElement('div');
    listEl.className = 'ew-devtools-list';
    host.appendChild(head);
    host.appendChild(listEl);
    container.appendChild(host);
};
const show = (visible) => {
    collapsed = !visible;
    render();
};
/**
 * 打开开发期面板：列出所有已挂载的 EwVueComponent 实例及状态。
 * 仅在浏览器环境生效，不依赖 Vue 运行时。
 */
const enableDevtools = (options = {}) => {
    if (typeof document === 'undefined')
        return;
    ensureStyle();
    if (!enabled) {
        createPanel(options.container || document.body);
        setInstanceObserver(onInstanceEvent);
        enabled = true;
    }
    show(options.visible !== false);
};
/** 关闭面板并解除实例监听 */
const disableDevtools = () => {
    setInstanceObserver(null);
    instances.clear();
    if (host && host.parentNode) {
        host.parentNode.removeChild(host);
    }
    host = null;
    listEl = null;
    countEl = null;
    toggleEl = null;
    collapsed = false;
    enabled = false;
};

// 版本信息（构建时注入，避免把整份 package.json 打进产物）
const version = "0.0.3"
    ;
// 库信息
const libraryInfo = {
    name: 'ew-vue-component',
    version,
    description: 'A powerful Vue 3 dynamic component wrapper',
    author: 'eveningwater <854806732@qq.com>',
    license: 'MIT'
};
// 插件安装函数（Vue 插件标准）
const install = (app, options) => {
    app.component('EwVueComponent', EwVueComponent);
    // 可选的全局配置
    if (options?.globalPlugins) {
        const pluginManager = getPluginManager();
        options.globalPlugins.forEach((p) => {
            pluginManager.register(p.name, p);
        });
    }
};
/**
 * 预加载异步组件：把解析结果写入全局缓存，
 * 后续 <EwVueComponent :is="loader" cache /> 可以直接命中缓存
 */
const preload = async (component) => {
    const key = getComponentKey(component);
    const cached = globalCache.get(key);
    if (cached)
        return cached;
    if (!isAsyncComponent(component)) {
        return component;
    }
    const loader = typeof component === 'function'
        ? component
        : component.__asyncLoader;
    const resolved = await loader();
    if (resolved) {
        globalCache.set(key, resolved);
    }
    return resolved;
};
// 带 install 的组件，支持 app.use(EwVueComponent)
const withInstall = (component) => {
    component.install = (app, options) => {
        install(app, options);
    };
    return component;
};
// 默认导出（已挂载 install，可直接 app.use）
var index = withInstall(EwVueComponent);

export { ComponentError, ComponentErrorType, EwVueComponent, createCustomPlugin, index as default, destroyGlobalResources, disableDevtools, enableDevtools, error, getComponentKey, getLocale, getPluginManager, install, installPlugin, isAsyncComponent, isComponent, isDevelopment, libraryInfo, log, plugin, preload, setLocale, setMessages, uninstallPlugin, utils, validateComponent, version, warn, withInstall };
//# sourceMappingURL=ew-vue-component.esm.mjs.map
