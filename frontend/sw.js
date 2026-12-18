/* SAARTH Versioned Service Worker
 * Uses Network-First for HTML, CSS, JS, and app assets when online so updated UI never mixes
 * stale cached stylesheets/scripts with fresh HTML, while falling back cleanly to SHELL_CACHE when offline.
 * NEVER blindly caches authenticated /api/* JSON payloads so user-specific data stays isolated in IndexedDB.
 */
const SHELL_CACHE = 'saarth-shell-v25';

const APP_SHELL_ASSETS = [
  '/',
  '/index.html',
  '/login.html',
  '/register.html',
  '/student.html',
  '/teacher.html',
  '/parent.html',
  '/institution.html',
  '/manifest.webmanifest',
  '/assets/images/saarth-icon.jpg',
  '/assets/images/hero-toward-light.jpg',
  '/css/tokens.css',
  '/css/base.css',
  '/css/layout.css',
  '/css/components.css',
  '/css/auth.css',
  '/css/portals.css',
  '/css/landing.css',
  '/css/responsive.css',
  '/js/config/appConfig.js',
  '/js/services/apiClient.js',
  '/js/core/authState.js',
  '/js/components/portalShell.js',
  '/js/components/siteTranslator.js',
  '/js/components/ambientBackdrop.js',
  '/js/pages/publicShell.js',
  '/js/components/preloader.js',
  '/js/components/scrollPath.js',
  '/js/components/authModal.js',
  '/js/components/vignetteBloomCanvas.js',
  '/js/components/textScrollParallax.js',
  '/js/pages/landing.js',
  '/js/offline/localDb.js',
  '/js/offline/capabilityManager.js',
  '/js/offline/syncManager.js',
  '/js/offline/downloadManager.js',
  '/js/offline/localAssessmentEngine.js',
  '/js/offline/offlineUi.js',
  '/js/components/studentChapterReader.js',
  '/js/components/blockRenderers.js',
  '/js/components/studentDigitalLab.js',
  '/js/components/studentSkillLab.js',
  '/js/components/studentNotesWidget.js',
  '/js/components/skillCodingStudio.js',
  '/js/components/skillFinanceStudio.js',
  '/js/components/studentAiTutor.js',
  '/js/sarthi/screenContextCollector.js',
  '/js/sarthi/uiActionExecutor.js',
  '/js/sarthi/sarthiWidget.js',
  '/js/pages/student.js',
  '/js/pages/teacher.js',
  '/js/pages/parent.js',
  '/js/pages/institution.js',
  '/vendor/ace/ace.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await Promise.allSettled(
      APP_SHELL_ASSETS.map(async (url) => {
        try {
          const req = new Request(url, { cache: 'reload' });
          const resp = await fetch(req);
          if (resp && resp.ok) {
            await cache.put(url, resp);
          }
        } catch (_) {}
      })
    );
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((k) => k !== SHELL_CACHE)
        .map((k) => caches.delete(k))
    );
    await self.clients.claim();
  })());
});

function isStaticAppAsset(url) {
  const p = url.pathname;
  if (p.startsWith('/api/')) return false;
  if (p === '/' || p.endsWith('.html') || p.endsWith('.webmanifest')) return true;
  if (p.startsWith('/css/') || p.startsWith('/js/') || p.startsWith('/assets/') || p.startsWith('/vendor/')) return true;
  return false;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (!isStaticAppAsset(url)) return;

  // Network-First for ALL HTML, CSS, JS & static assets when connected;
  // falls back to SHELL_CACHE strictly when offline so fresh deploys never mix stale assets.
  event.respondWith((async () => {
    try {
      const freshReq = new Request(request, { cache: 'no-cache' });
      const netResp = await fetch(freshReq);
      if (netResp && netResp.ok) {
        const cache = await caches.open(SHELL_CACHE);
        cache.put(url.pathname, netResp.clone()).catch(() => {});
      }
      return netResp;
    } catch (_) {
      const cached = await caches.match(url.pathname);
      if (cached) return cached;
      if (request.mode === 'navigate' || url.pathname.endsWith('.html') || url.pathname === '/') {
        const fallback = await caches.match('/index.html') || await caches.match('/student.html');
        if (fallback) return fallback;
      }
      return new Response('Offline — open a downloaded SAARTH portal page.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain' }
      });
    }
  })());
});
