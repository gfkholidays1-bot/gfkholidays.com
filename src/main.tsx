import React, {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { warmBootVideoCache } from './lib/videoStorage';
import { ensureCsrfToken } from './lib/csrf';

// Bootstrap session-cookie CSRF token early without mutating global window.fetch
ensureCsrfToken().catch(() => {});

// Start warming cached hero video immediately before React tree mounts
warmBootVideoCache();

class ErrorBoundary extends React.Component {
  constructor(props: any) {
    super(props);
    (this as any).state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error: any) {
    return { hasError: true, error };
  }
  render() {
    if ((this as any).state.hasError) {
      return <div style={{color:'red', padding:'20px'}}>{(this as any).state.error.toString()}<br/>{(this as any).state.error.stack}</div>;
    }
    return (this as any).props.children; 
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
