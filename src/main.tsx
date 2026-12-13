import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

declare global {
  interface Window {
    __checkDepotAppUpdate?: () => Promise<'updated' | 'up_to_date' | 'unavailable'>;
  }
}

const AUTO_APP_UPDATE_KEY = 'rangpur_depot_auto_app_update_v1';

function isAutoAppUpdateEnabled(): boolean {
  try {
    return localStorage.getItem(AUTO_APP_UPDATE_KEY) !== 'false';
  } catch {
    return true;
  }
}

if (
  typeof window !== 'undefined' &&
  'serviceWorker' in navigator &&
  window.location.hostname !== 'appassets.local' &&
  (window.location.protocol === 'https:' || window.location.hostname === 'localhost')
) {
  if (import.meta.env.PROD) {
    let reloadingForUpdate = false;
    let lastCheckMs = 0;

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloadingForUpdate || !isAutoAppUpdateEnabled()) return;
      reloadingForUpdate = true;
      window.location.reload();
    });

    const checkSwUpdate = async (): Promise<'updated' | 'up_to_date' | 'unavailable'> => {
      try {
        const reg =
          (await navigator.serviceWorker.getRegistration()) ||
          (await navigator.serviceWorker.register('./sw.js'));
        await reg.update();
        if (reg.waiting || reg.installing) {
          return 'updated';
        }
        return 'up_to_date';
      } catch {
        return 'unavailable';
      }
    };

    window.__checkDepotAppUpdate = checkSwUpdate;

    navigator.serviceWorker
      .register('./sw.js')
      .then((reg) => {
        lastCheckMs = Date.now();
        void reg.update().catch(() => {});
      })
      .catch(() => {
        // Ignore SW registration failures in embedded contexts
      });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible' || !isAutoAppUpdateEnabled()) return;
      const now = Date.now();
      if (now - lastCheckMs < 30_000) return;
      lastCheckMs = now;
      void checkSwUpdate();
    });
  } else {
    window.__checkDepotAppUpdate = async () => 'unavailable';
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => {
        regs.forEach((reg) => {
          void reg.unregister();
        });
      })
      .catch(() => {});
  }
}

createRoot(document.getElementById('root')!).render(<App />);
