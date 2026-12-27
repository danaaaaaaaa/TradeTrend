/**
 * Service Worker für das Hosting ohne eigenen Server (z. B. GitHub Pages):
 * GitHub kann keine Sicherheitsrichtlinie mitsenden. Die Angabe in index.html
 * gilt nur für die Seite selbst, daher wird sie hier allen Dateien beigefügt,
 * also auch den Hintergrundprozessen für PDF und OCR.
 */
const POLICY = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; " +
  "connect-src 'self' data: blob:; img-src 'self' data: blob:; font-src 'self' data: blob:; " +
  "style-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method === 'GET' && request.url.startsWith(self.location.origin))
    event.respondWith(addPolicy(request));
});

async function addPolicy(request) {
  const response = await fetch(request);
  const headers = new Headers(response.headers);
  headers.set('Content-Security-Policy', POLICY);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
