const typescript = require('@rollup/plugin-typescript');
const json = require('@rollup/plugin-json');
const postcss = require('rollup-plugin-postcss');
const replace = require('@rollup/plugin-replace');
const dts = require('rollup-plugin-dts').default;
const { writeFileSync } = require('fs');
const pkg = require('./package.json');

const banner = `/**
 * ew-vue-component - Vue 3 动态组件库
 * (c) ${new Date().getFullYear()} eveningwater
 * Released under the MIT License.
 */`;

const external = ['vue'];
const globals = { vue: 'Vue' };

// 生成 Node 入口文件：
// - dist/index.js 走 CJS，可以按 NODE_ENV 动态切换产物
// - dist/index.mjs 必须是合法的 ESM 语法（export * from 只能接字符串字面量）
function writeEntryFiles() {
  const fs = require('fs');
  if (!fs.existsSync('dist')) {
    fs.mkdirSync('dist', { recursive: true });
  }
  writeFileSync(
    'dist/index.js',
    `// Auto-generated CJS entry\n'use strict';\nif (process.env.NODE_ENV === 'production') {\n  module.exports = require('./ew-vue-component.cjs.prod.js');\n} else {\n  module.exports = require('./ew-vue-component.cjs.js');\n}\n`
  );
  writeFileSync(
    'dist/index.mjs',
    `// Auto-generated ESM entry\nexport * from './ew-vue-component.esm.mjs';\nexport { default } from './ew-vue-component.esm.mjs';\n`
  );
}

const entryFilePlugin = {
  name: 'entry-file-generator',
  buildEnd() {
    writeEntryFiles();
  }
};

const devReplace = replace({
  preventAssignment: true,
  values: {
    __EW_DEV__: 'true',
    __EW_VERSION__: JSON.stringify(pkg.version)
  }
});

const prodReplace = replace({
  preventAssignment: true,
  values: {
    __EW_DEV__: 'false',
    __EW_VERSION__: JSON.stringify(pkg.version)
  }
});

const sharedPlugins = [json()];

module.exports = [
  // 开发产物：ESM + CJS + 浏览器全局
  {
    input: 'src/index.ts',
    external,
    output: [
      {
        file: 'dist/ew-vue-component.esm.mjs',
        format: 'es',
        sourcemap: true,
        banner
      },
      {
        file: 'dist/ew-vue-component.cjs.js',
        format: 'cjs',
        exports: 'named',
        sourcemap: true,
        banner
      },
      {
        file: 'dist/ew-vue-component.global.js',
        format: 'iife',
        name: 'EwVueComponent',
        exports: 'named',
        globals,
        sourcemap: true,
        banner
      }
    ],
    plugins: [
      ...sharedPlugins,
      devReplace,
      typescript({
        tsconfig: './tsconfig.json',
        declaration: true,
        declarationDir: 'dist',
        rootDir: 'src',
        declarationMap: true
      }),
      entryFilePlugin
    ]
  },
  // 生产产物：ESM + CJS + 浏览器全局
  {
    input: 'src/index.ts',
    external,
    output: [
      {
        file: 'dist/ew-vue-component.esm.prod.mjs',
        format: 'es',
        sourcemap: true,
        banner
      },
      {
        file: 'dist/ew-vue-component.cjs.prod.js',
        format: 'cjs',
        exports: 'named',
        sourcemap: true,
        banner
      },
      {
        file: 'dist/ew-vue-component.global.prod.js',
        format: 'iife',
        name: 'EwVueComponent',
        exports: 'named',
        globals,
        sourcemap: true,
        banner
      }
    ],
    plugins: [
      ...sharedPlugins,
      prodReplace,
      typescript({
        tsconfig: './tsconfig.json',
        declaration: false,
        declarationMap: false,
        rootDir: 'src'
      })
    ]
  },
  // 瘦身入口（core）：只包含渲染内核与工具函数
  {
    input: 'src/core.ts',
    external,
    output: [
      {
        file: 'dist/core.mjs',
        format: 'es',
        sourcemap: true,
        banner
      },
      {
        file: 'dist/core.cjs',
        format: 'cjs',
        exports: 'named',
        sourcemap: true,
        banner
      }
    ],
    plugins: [
      ...sharedPlugins,
      devReplace,
      typescript({
        tsconfig: './tsconfig.json',
        declaration: false,
        declarationMap: false,
        rootDir: 'src'
      })
    ]
  },
  // 瘦身入口（core）生产产物
  {
    input: 'src/core.ts',
    external,
    output: [
      {
        file: 'dist/core.prod.mjs',
        format: 'es',
        sourcemap: true,
        banner
      },
      {
        file: 'dist/core.prod.cjs',
        format: 'cjs',
        exports: 'named',
        sourcemap: true,
        banner
      }
    ],
    plugins: [
      ...sharedPlugins,
      prodReplace,
      typescript({
        tsconfig: './tsconfig.json',
        declaration: false,
        declarationMap: false,
        rootDir: 'src'
      })
    ]
  },
  // 样式
  {
    input: 'src/styles.css',
    output: { file: 'dist/ew-vue-component.css' },
    plugins: [
      postcss({ extract: true, minimize: true, sourceMap: true, config: { path: './postcss.config.js' } })
    ]
  },
  // 类型声明文件
  {
    input: 'src/index.ts',
    output: { file: 'dist/ew-vue-component.d.ts', format: 'es' },
    external,
    plugins: [
      dts({
        respectExternal: true,
        compilerOptions: {
          baseUrl: '.',
          paths: {
            '@/*': ['src/*']
          }
        }
      }),
      {
        name: 'clean-extra-dts',
        buildEnd() {
          const fs = require('fs');
          const path = require('path');
          const distDir = path.join(__dirname, 'dist');
          if (!fs.existsSync(distDir)) return;
          const keep = ['ew-vue-component.d.ts', 'ew-vue-component.d.ts.map', 'core.d.ts', 'core.d.ts.map'];
          fs.readdirSync(distDir).forEach(file => {
            if ((file.endsWith('.d.ts') || file.endsWith('.d.ts.map')) && !keep.includes(file)) {
              fs.unlinkSync(path.join(distDir, file));
            }
          });
        }
      }
    ]
  },
  // core 入口的类型声明
  {
    input: 'src/core.ts',
    output: { file: 'dist/core.d.ts', format: 'es' },
    external,
    plugins: [
      dts({
        respectExternal: true,
        compilerOptions: {
          baseUrl: '.',
          paths: {
            '@/*': ['src/*']
          }
        }
      })
    ]
  }
];