const CACHE = 'satirarasi-954cd993c90d';
const FILES = ['./', 'app.css', 'app.js', 'audio/645fb12db0d9.bin', 'audio/b862decc9c47.bin', 'audio/c24c68810da8.bin', 'audio/c4ad36dfe0c7.bin', 'audio/index.json', 'audio/stories.json', 'content/dict.txt', 'content/drills.txt', 'content/drills2.txt', 'content/duckling.txt', 'content/fisherman.txt', 'content/index.txt', 'content/land.txt', 'content/league.txt', 'content/magi.txt', 'content/zarathustra.txt', 'core.js', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'index.html', 'manifest.webmanifest', 'quiz.js', 'voice.js'];
// Sound packs are named after their content, so an update reuses the copy already on the device.
const isPack = f => f.endsWith('.bin');
// One dropped request must not cancel the whole offline copy: each file gets three tries.
async function grab(c, f, opt) {
  for (let i = 0; ; i++) {
    try { const r = await fetch(new Request(f, opt)); if (!r.ok) throw new Error(f + ' ' + r.status); await c.put(f, r); return; }
    catch (e) { if (i >= 2) throw e; await new Promise(r => setTimeout(r, 1000 * (i + 1))); }
  }
}
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(async c => {
    await Promise.all(FILES.filter(f => !isPack(f)).map(f => grab(c, f, { cache: 'reload' })));
    for (const f of FILES.filter(isPack)) {
      const old = await caches.match(f);
      if (old) await c.put(f, old); else await grab(c, f);
    }
  }).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('satirarasi-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});