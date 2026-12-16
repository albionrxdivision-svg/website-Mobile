import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

declare global {
  interface Window {
    __checkDepotAppUpdate?: () => Promise<'updated' | 'up_to_date' | 'unavailable'>;
  }
}

const AUTO_APP_UPDATE_KEY = 'rangpur_depot_auto_app_update_v1';
const RELOADED_BUILD_SESSION_KEY = 'rangpur_depot_reloaded_build_id_v1';
const CURRENT_BUILD_ID = String(import.meta.env.VITE_APP_BUILD_ID || '').trim();

function isAutoAppUpdateEnabled(): boolean {
  try {
    return localStorage.getItem(AUTO_APP_UPDATE_KEY) !== 'false';
  } catch {
    return true;
  }
}

function canCheckLiveUpdates(): boolean {
  if (typeof window === 'undefined') return false;
  if (!import.meta.env.PROD) return false;
  if (window.location.hostname === 'appassets.local') return false;
  return window.location.protocol === 'https:' || window.location.hostname === 'localhost';
}

async function clearRuntimeCaches(): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  try {
    const keys = await window.caches.keys();
    await Promise.all(keys.map((k) => window.caches.delete(k).catch(() => false)));
  } catch {
    // Ignore cache clear failures
  }
}

function resolveAppBasePath(): string {
  const rawBase = String(import.meta.env.BASE_URL || '/').trim();
  if (!rawBase || rawBase === './') return '/';
  const withLeading = rawBase.startsWith('/') ? rawBase : `/${rawBase}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

async function fetchLatestBuildId(): Promise<string | null> {
  if (typeof window === 'undefined' || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return null;
  }
  try {
    const appBase = resolveAppBasePath();
    const url = new URL(`${appBase}version.json`, window.location.origin);
    url.searchParams.set('t', String(Date.now()));
    const res = await fetch(url.toString(), {
      cache: 'no-store',
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        Pragma: 'no-cache',
      },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { buildId?: unknown };
    return typeof data?.buildId === 'string' && data.buildId.trim()
      ? data.buildId.trim()
      : null;
  } catch {
    return null;
  }
}

if (canCheckLiveUpdates()) {
  let reloadingForUpdate = false;
  let lastCheckMs = 0;
  const appBase = resolveAppBasePath();
  const swUrl = `${appBase}sw.js`;

  const triggerCleanReload = (targetBuildId?: string) => {
    if (reloadingForUpdate) return;
    if (targetBuildId) {
      try {
        if (sessionStorage.getItem(RELOADED_BUILD_SESSION_KEY) === targetBuildId) {
          return;
        }
        sessionStorage.setItem(RELOADED_BUILD_SESSION_KEY, targetBuildId);
      } catch {
        // Ignore sessionStorage errors
      }
    }
    reloadingForUpdate = true;
    window.location.reload();
  };

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (isAutoAppUpdateEnabled()) {
        triggerCleanReload();
      }
    });
  }

  const checkLiveAppUpdate = async (options?: {
    forceReload?: boolean;
  }): Promise<'updated' | 'up_to_date' | 'unavailable'> => {
    try {
      let swHasUpdate = false;

      if ('serviceWorker' in navigator) {
        const reg =
          (await navigator.serviceWorker.getRegistration(appBase)) ||
          (await navigator.serviceWorker.register(swUrl, { scope: appBase }).catch(() => undefined));

        if (reg) {
          await reg.update().catch(() => {});

          if (reg.waiting) {
            swHasUpdate = true;
            reg.waiting.postMessage({ type: 'SKIP_WAITING' });
          } else if (reg.installing) {
            swHasUpdate = true;
            const installing = reg.installing;
            installing.addEventListener('statechange', () => {
              if (installing.state === 'installed' && reg.waiting) {
                reg.waiting.postMessage({ type: 'SKIP_WAITING' });
              }
            });
          }
        }
      }

      const remoteBuildId = await fetchLatestBuildId();
      if (remoteBuildId && CURRENT_BUILD_ID && remoteBuildId !== CURRENT_BUILD_ID) {
        let alreadyReloadedForBuild = false;
        try {
          alreadyReloadedForBuild =
            sessionStorage.getItem(RELOADED_BUILD_SESSION_KEY) === remoteBuildId;
        } catch {
          alreadyReloadedForBuild = false;
        }

        if (!alreadyReloadedForBuild) {
          await clearRuntimeCaches();
          if (isAutoAppUpdateEnabled() || options?.forceReload) {
            triggerCleanReload(remoteBuildId);
          }
          return 'updated';
        }
      }

      if (swHasUpdate) {
        if (options?.forceReload || isAutoAppUpdateEnabled()) {
          window.setTimeout(() => triggerCleanReload(), 500);
        }
        return 'updated';
      }

      return 'up_to_date';
    } catch {
      return 'unavailable';
    }
  };

  window.__checkDepotAppUpdate = () => checkLiveAppUpdate({ forceReload: true });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker
      .register(swUrl, { scope: appBase })
      .then((reg) => {
        lastCheckMs = Date.now();
        void reg.update().catch(() => {});
      })
      .catch(() => {
        // Ignore SW registration failures in embedded contexts
      });
  }

  window.setTimeout(() => {
    if (isAutoAppUpdateEnabled()) {
      void checkLiveAppUpdate();
    }
  }, 1500);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !isAutoAppUpdateEnabled()) return;
    const now = Date.now();
    if (now - lastCheckMs < 15_000) return;
    lastCheckMs = now;
    void checkLiveAppUpdate();
  });

  window.addEventListener('online', () => {
    if (!isAutoAppUpdateEnabled()) return;
    lastCheckMs = Date.now();
    void checkLiveAppUpdate();
  });

  window.setInterval(() => {
    if (document.visibilityState !== 'visible' || !isAutoAppUpdateEnabled()) return;
    const now = Date.now();
    if (now - lastCheckMs < 55_000) return;
    lastCheckMs = now;
    void checkLiveAppUpdate();
  }, 60_000);
} else {
  window.__checkDepotAppUpdate = async () => 'unavailable';
  if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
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
