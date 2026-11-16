import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import AuthGate from './auth/AuthGate';
import OtaKitReady from './OtaKitReady';
import './styles.css';
import './figma-approved.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <OtaKitReady />
    <AuthGate><App /></AuthGate>
  </React.StrictMode>,
);
