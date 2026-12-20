import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Where the API server runs during local development (npm run dev)
const API = 'http://localhost:3001';

// In development, open the admin page for /admin and /admin/… (in production the server does this)
const adminPage = {
  name: 'admin-page',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (/^\/admin(\/|$|\?)/.test(req.url) && !req.url.startsWith('/admin.html')) req.url = '/admin.html';
      next();
    });
  },
};

export default defineConfig({
  plugins: [react(), adminPage],
  build: {
    // Two separate pages: the chat app and the admin panel
    rollupOptions: { input: { main: 'index.html', admin: 'admin.html' } },
  },
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': API,
      '/uploads': API,
      '/socket.io': { target: API, ws: true },
    },
  },
});
