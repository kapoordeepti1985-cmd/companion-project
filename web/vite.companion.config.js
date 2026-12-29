import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { proxy } from './proxy.js'

export default defineConfig({
  root: fileURLToPath(new URL('./companion', import.meta.url)),
  plugins: [react({ jsxImportSource: '@shared/i18n' })],   // every text goes through the chosen language
  resolve: { alias: { '@shared': fileURLToPath(new URL('./shared', import.meta.url)) } },
  server: { port: 5174, strictPort: true, proxy },
  preview: { port: 5174, proxy },
  build: { outDir: fileURLToPath(new URL('./dist/companion', import.meta.url)), emptyOutDir: true },
})
