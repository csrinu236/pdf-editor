/* Keeps a copy of the editor in the browser, so that it opens without the internet. The newest files win whenever they can be had;
   fonts and the scan reader are big, so they are kept once they have been used. PDFs never come through here. */
const STORE = 'pdf-editor', SHELL = ['./', 'index.html', 'style.css', 'app.js', 'script.js', 'wrap.js', 'para.js', 'down.js', 'drag.js', 'brush.js', 'find.js', 'lock.js', 'small.js', 'erase.js', 'shade.js', 'jpg.js', 'forms.js', 'read.js', 'photos.js', 'phone.js', 'icon.svg', 'manifest.webmanifest', 'lib/pdf.min.js', 'lib/pdf.worker.min.js', 'lib/pdf-lib.min.js'];
self.addEventListener('install', e => e.waitUntil(caches.open(STORE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(STORE), had = await c.match(e.request, {ignoreSearch: true});
    const fresh = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; });
    if (!had) return fresh;
    return Promise.race([fresh.catch(() => had), new Promise(r => setTimeout(r, 4000, had))]).then(r => r.ok ? r.clone() : had);
  })());
});
