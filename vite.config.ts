import react from '@vitejs/plugin-react'
import { join } from 'node:path'
import { defineConfig } from 'vite'
import { licenses } from './licenses.ts'
import { nodePolyfills } from 'vite-plugin-node-polyfills'

// The Railgun packages expect some parts of Node.
const globals = { Buffer: true, global: true, process: true },
  node = () => nodePolyfills({ globals }),
  { collect, write } = licenses()

export default defineConfig({
  root: join(import.meta.dirname, 'web'),
  publicDir: join(import.meta.dirname, 'public'),
  // The system drive has little room, so the cache stays in the project folder.
  cacheDir: join(import.meta.dirname, '.scratch', 'vite'),
  plugins: [react(), node(), write],
  // Workers are built on their own, so they need their own plugins. The one for Node names its globals only for the page.
  worker: {
    format: 'es',
    plugins: () => [node(), collect],
    rolldownOptions: {
      transform: {
        inject: Object.fromEntries(
          Object.keys(globals).map((name) => [
            name,
            `vite-plugin-node-polyfills/shims/${name.toLowerCase()}`,
          ]),
        ),
      },
    },
  },
  // The security rules of our server refuse fonts that are written into the style sheet.
  build: {
    outDir: join(import.meta.dirname, 'dist'),
    emptyOutDir: true,
    target: 'es2023',
    assetsInlineLimit: 0,
  },
})
