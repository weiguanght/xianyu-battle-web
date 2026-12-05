/* Only static, same-origin files; no API and no remote media. */
const CACHE = 'xianyu-offline-9dd5941fe5d3';
const BASE = new URL('./', self.location.href);
const marker = new URL('__offline_complete__', BASE).href;
const shell = ['index.html','style.css','cjs.js','helpers.js','platform.js','offline.js','bootstrap.js','controls.js','precache.json'];
let filling;
self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  await cache.addAll(shell.map(file => new URL(file, BASE).href));
  await self.skipWaiting();
})()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith('xianyu-offline-') && name !== CACHE) await caches.delete(name);
  await self.clients.claim();
})()));
async function rangeResponse(request, response) {
  const range = request.headers.get('range');
  if (!range || !response.ok) return response;
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!match) return response;
  const body = await response.arrayBuffer();
  const size = body.byteLength;
  const start = match[1] ? Number(match[1]) : Math.max(0,size-Number(match[2]));
  const end = match[1] && match[2] ? Math.min(size-1,Number(match[2])) : size-1;
  if (start >= size || end < start) return new Response(null,{status:416,headers:{'Content-Range':`bytes */${size}`}});
  const headers = new Headers(response.headers);
  headers.set('Content-Range',`bytes ${start}-${end}/${size}`);
  headers.set('Content-Length',String(end-start+1));
  headers.set('Accept-Ranges','bytes');
  return new Response(body.slice(start,end+1),{status:206,headers});
}
self.addEventListener('fetch', event => {
  const request = event.request, url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== BASE.origin || !url.pathname.startsWith(BASE.pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = url.href.replace(/[?#].*$/, '');
    const stored = await cache.match(key);
    if (stored) return rangeResponse(request,stored);
    if (request.mode === 'navigate' && (url.pathname === BASE.pathname || url.pathname === BASE.pathname + 'index.html')) {
      const index = await cache.match(new URL('index.html',BASE).href);
      if (index) return index;
    }
    const response = await fetch(request);
    if (response.ok && response.status === 200) await cache.put(key,response.clone());
    return response;
  })());
});
self.addEventListener('message', event => {
  const port = event.ports[0];
  if (!port) return;
  if (event.data.type === 'STATUS') {
    event.waitUntil(caches.open(CACHE).then(cache => cache.match(marker)).then(response => port.postMessage({ready:!!response})));
  }
  if (event.data.type !== 'CACHE_ALL') return;
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(CACHE);
      const files = await (await fetch(new URL('precache.json',BASE))).json();
      let current = 0;
      if (!filling) filling = (async () => {
        let next = 0;
        await Promise.all(Array.from({length:6}, async () => {
          while (next < files.length) {
            const url = new URL(files[next++],BASE).href;
            if (!(await cache.match(url))) {
              const response = await fetch(url);
              if (!response.ok) throw new Error(`资源加载失败 (${response.status})：${url}`);
              await cache.put(url,response);
            }
            current++;
            if (current % 40 === 0) port.postMessage({current,total:files.length});
          }
        }));
        await cache.put(marker,new Response('complete'));
      })().finally(() => {filling = null;});
      await filling;
      port.postMessage({done:true});
    } catch (error) {port.postMessage({error:error.message});}
  })());
});
