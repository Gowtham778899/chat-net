// Entry of the Chat Net Bots console (bots.html, served at /bots).
// Logged-in Chat Net users create and manage their bots here.
import React from 'react';
import { createRoot } from 'react-dom/client';
import BotsApp from './BotsApp.jsx';
import '../styles/tokens.css';
import '../styles/base.css';
import '../styles/components.css';
import './bots.css';

createRoot(document.getElementById('root')).render(<BotsApp />);
