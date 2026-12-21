import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { proxy } from './proxy.js'

export default defineConfig({
  root: fileURLToPath(new URL('./dating', import.meta.url)),
  plugins: [react()],
  resolve: { alias: { '@shared': fileURLToPath(new URL('./shared', import.meta.url)) } },
  server: { port: 5173, strictPort: true, proxy },
  preview: { port: 5173, proxy },
  build: { outDir: fileURLToPath(new URL('./dist/dating', import.meta.url)), emptyOutDir: true },
})
