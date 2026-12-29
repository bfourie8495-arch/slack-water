// Hands out the copy of the game that src/offline.ts has put away on this phone, so it opens without a signal.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method === 'GET' && request.url.startsWith(self.registration.scope)) event.respondWith(answer(request));
});

async function answer(request) {
  // A file's name is enough to go by: it changes whenever the contents do.
  const kept = await caches.match(request, { ignoreSearch: true, ignoreVary: true });
  // Refreshing the page, and the game looking for a newer version of itself, both ask for something fresh.
  const fresh = request.cache === 'no-cache' || request.cache === 'reload';
  if (kept && !fresh) return kept;
  try {
    const response = await fetch(request);
    return response.ok || !kept ? response : kept;
  } catch (problem) {
    if (kept) return kept;
    throw problem;
  }
}
