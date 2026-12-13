import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// В dev-режиме /api и /health проксируются на backend: браузер видит один origin,
// поэтому cookie SameSite=Strict работает без CORS.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': { target: process.env.API_URL ?? 'http://localhost:3000', changeOrigin: false },
      '/health': { target: process.env.API_URL ?? 'http://localhost:3000' },
    },
  },
  preview: {
    port: 4173,
    proxy: { '/api': { target: process.env.API_URL ?? 'http://localhost:3000' } },
  },
});
