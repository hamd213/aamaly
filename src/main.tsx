import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import OtaKitReady from './OtaKitReady';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <OtaKitReady />
    <App />
  </React.StrictMode>,
);
