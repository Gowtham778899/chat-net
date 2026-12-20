// Entry point of the admin panel (admin.html, served at /admin). It is a separate page from the user app,
// so admins never download the chat app and the two never share styles.
import React from 'react';
import { createRoot } from 'react-dom/client';
import AdminApp from './AdminApp.jsx';

document.documentElement.style.colorScheme = 'dark';   // the admin panel is dark only

createRoot(document.getElementById('root')).render(<AdminApp />);
