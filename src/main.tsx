import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

if ('serviceWorker' in navigator) {
  registerSW({
    immediate: true,
    onRegisterError() {
      // Offline SW registration fallback — app continues functioning normally via local storage
    },
  });
}

createRoot(document.getElementById('root')!).render(<App />);
