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
      else if (/^\/bots(\/|$|\?)/.test(req.url) && !req.url.startsWith('/bots.html')) req.url = '/bots.html';
      next();
    });
  },
};

export default defineConfig({
  plugins: [react(), adminPage],
  build: {
    // Separate pages: the chat app, the admin panel and the Bots console
    rollupOptions: { input: { main: 'index.html', admin: 'admin.html', bots: 'bots.html' } },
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
