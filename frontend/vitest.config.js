import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    testTimeout: 30000, // t-SNE and video tests are CPU-bound; slow CI runners need headroom
    setupFiles: [],
  },
})
