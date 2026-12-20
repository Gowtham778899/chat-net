// Entry point of the user app (index.html). The admin panel has its own entry: src/admin/main.jsx.
import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles/index.css';
import { applyMode, readMode } from './components/ThemeToggle.jsx';

// Apply the saved light/dark choice before the first paint, so the page never flashes the wrong colours
applyMode(readMode());

createRoot(document.getElementById('root')).render(<App />);
