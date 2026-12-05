import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import AuthGate from './auth/AuthGate';
import ErrorBoundary from './components/ErrorBoundary';
import OtaReady from './components/OtaReady';
import './styles.css';
import './figma-approved.css';
import './figma-trial.css';
import './aamaly-palette.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <OtaReady>
        <AuthGate>
          <App />
        </AuthGate>
      </OtaReady>
    </ErrorBoundary>
  </React.StrictMode>,
);
