import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import AuthGate from './auth/AuthGate';
import OtaReady from './components/OtaReady';
import './styles.css';
import './figma-approved.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AuthGate><OtaReady><App /></OtaReady></AuthGate>
  </React.StrictMode>,
);
