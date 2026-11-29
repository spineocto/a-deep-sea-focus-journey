import { defineConfig } from 'vitest/config'
import path from 'path'

// https://vitejs.dev/config/
export default defineConfig({
  // GitHub Pages serves the site from /<repo>/ — assets must resolve relative to it.
  base: '/a-deep-sea-focus-journey/',
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
  },
})
