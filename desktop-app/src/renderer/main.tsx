import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles/global.css';
import { PLATFORM } from './lib/platform';

// Lets the styles make room for the Mac's traffic lights, or drop the space
// kept for Windows' caption buttons, before anything is drawn.
document.documentElement.dataset.platform = PLATFORM;

const root = ReactDOM.createRoot(document.getElementById('root')!);
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
