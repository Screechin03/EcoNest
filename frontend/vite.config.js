import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 1000, // Increase the chunk size warning limit (in kB)
    rollupOptions: {
      output: {
        // Only React core gets a long-lived vendor chunk. Everything else
        // (leaflet, date pickers, icons) is left to Rollup so it ships with
        // the lazy route that uses it instead of blocking the home page.
        manualChunks(id) {
          if (/node_modules\/(react|react-dom|react-router|react-router-dom|scheduler)\//.test(id)) {
            return 'vendor-react';
          }
        }
      }
    }
  },
  server: {
    port: 5173,
    historyApiFallback: true, // Enable SPA routing
    proxy: {
      // For local development, proxy API requests to the backend
      '/api': {
        target: 'http://localhost:8000',
        changeOrigin: true
      }
    }
  }
})
