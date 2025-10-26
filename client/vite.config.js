import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  server: {
    port: 3000
  },
  build: {
    target: 'es2015',
    minify: 'terser',
    terserOptions: {
      compress: {
        drop_console: true,
        drop_debugger: true,
        pure_funcs: ['console.log']
      }
    },
    rollupOptions: {
      output: {
        manualChunks: undefined,
        compact: true
      }
    },
    cssCodeSplit: false,
    chunkSizeWarningLimit: 1000
  },
  optimizeDeps: {
    include: ['vue'],
    esbuildOptions: {
      target: 'es2015'
    }
  }
})
