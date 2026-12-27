import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'react-vendor': ['react', 'react-dom'],
          'leaflet-vendor': ['leaflet', 'react-leaflet'],
          'icons-vendor': ['lucide-react'],
          'socket-vendor': ['socket.io-client']
        }
      }
    }
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:5005',
        changeOrigin: true
      },
      '/uploads': {
        target: 'http://127.0.0.1:5005',
        changeOrigin: true
      },
      '/socket.io': {
        target: 'http://127.0.0.1:5005',
        ws: true
      }
    }
  }
});
