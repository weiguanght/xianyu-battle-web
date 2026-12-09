/* Only static, same-origin files; no API and no remote media. */
const CACHE = 'xianyu-offline-658a9ab148c2';
const BASE = new URL('./', self.location.href);
const marker = new URL('__offline_complete__', BASE).href;
const shell = ['index.html','install.html','install.js','manifest.webmanifest','style.css','cjs.js','helpers.js','platform.js','audio.js','offline.js','portrait.js','speed.js','subgame.js','sandbox.js','rank.js','cheats.js','trash.js','menu.js','bootstrap.js','controls.js','precache.json'].concat(["audio.f4e4af26f31b.js", "bootstrap.4b1827d97da5.js", "cheats.f65a24d5ca8c.js", "cjs.a80f821646ee.js", "controls.dba1964fb8a9.js", "helpers.0cf1b6045d45.js", "install.bd9274166c69.js", "manifest.7f5a7bf3b134.webmanifest", "menu.d5be5b571517.js", "offline.165cd7ef1872.js", "platform.de68432c0b51.js", "portrait.b646bb53d5c4.js", "rank.a8664110cf84.js", "sandbox.875b161de3fd.js", "speed.7f88e816876e.js", "style.d1f1d132e409.css", "subgame.c1a283c2a6e0.js", "trash.9f1a9d5ac87c.js"]);
let filling;
async function fetchWithRetry(url, options) {
  for (let attempt = 0; ; attempt++) {
    try {return await fetch(url, options);}
    catch (error) {
      if (attempt >= 2) throw error;
      await new Promise(resolve => setTimeout(resolve, 150 * (attempt + 1)));
    }
  }
}
function completeResponse(response) {
  if (response.status !== 206) return response;
  // A media server may use 206 even when the response contains the entire file.
  // Only normalize a provably complete range; never cache a partial fragment.
  const range = /^bytes 0-(\d+)\/(\d+)$/.exec(response.headers.get('Content-Range') || '');
  if (!range || Number(range[1]) + 1 !== Number(range[2])) return response;
  const headers = new Headers(response.headers);
  headers.delete('Content-Range');
  return new Response(response.body, {status:200, headers});
}
async function downloadComplete(url) {
  // Audio playback can leave a 206 response in the browser HTTP cache. Bypass
  // it when preloading the complete game (Cache.put rejects partial responses).
  let response = completeResponse(await fetchWithRetry(url, {cache:'no-store'}));
  if (response.status === 206) {
    const retry = new URL(url);
    retry.searchParams.set('__offline_full', Date.now().toString());
    response = completeResponse(await fetchWithRetry(retry.href, {cache:'no-store'}));
  }
  if (response.status !== 200) throw new Error(`完整资源加载失败 (${response.status})：${url}`);
  return response;
}
self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  // updateViaCache:none only refreshes sw.js. addAll() could otherwise copy
  // still-fresh HTTP-cached HTML/JS from the previous deployment forever.
  await Promise.all(shell.map(async file => {
    const url = new URL(file, BASE).href;
    const response = await fetchWithRetry(url, {cache:'no-store'});
    if (response.status !== 200) throw new Error(`启动文件加载失败 (${response.status})：${url}`);
    await cache.put(url, response);
  }));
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
    // Installation must see fresh Apple meta tags and manifest. Offline
    // fallback is allowed, but never clear saves or auto-reload a battle.
    if (url.pathname === BASE.pathname + 'install.html' || url.pathname.endsWith('.webmanifest')) {
      try {
        const response = await fetchWithRetry(request, {cache:'no-store'});
        if (response.status === 200) {await cache.put(key,response.clone()); return response;}
        if (!stored) return response;
      } catch (error) {if (!stored) throw error;}
      return stored;
    }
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
              const response = await downloadComplete(url);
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
