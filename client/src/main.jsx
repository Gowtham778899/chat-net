import React, { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';
import './glass.css';
import { applyMode, readMode } from './components/ThemeToggle.jsx';

// The admin site is loaded only at /admin, so normal users never download it.
const AdminApp = lazy(() => import('./admin/AdminApp.jsx'));
const isAdmin = window.location.pathname.replace(/\/+$/, '') === '/admin' || window.location.pathname.startsWith('/admin/');
if (isAdmin) document.title = 'Chat Net Admin';
// Admin is dark-only; the user app follows the saved light/dark choice
applyMode(isAdmin ? 'dark' : readMode());

createRoot(document.getElementById('root')).render(
  isAdmin ? <Suspense fallback={<div className="splash"><span>Chat Net Admin</span></div>}><AdminApp /></Suspense> : <App />
);
