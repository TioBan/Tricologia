import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// Registra o Service Worker para pré-cache de todo o shell e do binário /sqlite3.wasm
registerSW({
  immediate: true,
  onRegisteredSW(_swUrl, registration) {
    if (registration) {
      registration.update().catch(() => {});
    }
  },
  onRegisterError(error) {
    console.warn('[PWA] Falha ao registrar Service Worker:', error);
  },
});

createRoot(document.getElementById('root')!).render(<App />);
