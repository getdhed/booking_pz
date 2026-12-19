import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const backend = 'http://127.0.0.1:' + (process.env.PORT || 3002);

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    fs: { allow: [fileURLToPath(new URL('..', import.meta.url))] },
    proxy: {
      '/api': { target: backend, changeOrigin: false },
      '/openapi.json': { target: backend, changeOrigin: false },
      '/public': { target: backend, changeOrigin: false }
    }
  },
  define: {
    __BOOKING_BACKEND__: JSON.stringify(backend)
  }
});
