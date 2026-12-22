import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  publicDir: '../web/public',
  build: { outDir: '../pages-dist', emptyOutDir: true }
})
