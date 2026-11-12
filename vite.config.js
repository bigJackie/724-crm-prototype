import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    port: 5180,
  },
  build: {
    // 原型阶段不追首屏体积，关掉 chunk 警告噪音
    chunkSizeWarningLimit: 3000,
  },
})
