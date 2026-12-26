import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'
import type { Plugin } from 'vite'

// Only in builds: the dev server needs inline scripts for hot reload.
const csp: Plugin = {
  name: 'csp',
  apply: 'build',
  transformIndexHtml: () => [{
    tag: 'meta',
    attrs: { 'http-equiv': 'Content-Security-Policy', content: "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' planflow-ext:; style-src 'self' 'unsafe-inline'; img-src 'self' data:" },
    injectTo: 'head-prepend',
  }],
}

export default defineConfig({
  main: {
    build: {
      rollupOptions: {
        input: { index: 'src/main/index.ts', daemon: 'src/main/daemon.ts', 'extension-host': 'src/main/extension-host.ts' },
        // Shared chunks stay beside the entries: paths to resources are relative to the built file.
        output: { chunkFileNames: '[name]-[hash].js' },
      },
    },
  },
  preload: { build: { rollupOptions: { output: { format: 'cjs', entryFileNames: '[name].cjs' } } } },
  renderer: { plugins: [react(), csp] },
})
