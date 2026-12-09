// Text and mocked browser/cache APIs only. No game, images or canvas pixels.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = fs.existsSync(path.join(__dirname, '../sw.js'))
  ? path.resolve(__dirname, '..') : path.resolve(__dirname, '../web');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');

function fullscreenContext(navigator, supported = false) {
  const elements = Object.fromEntries(['GameCanvas', 'fullscreen-toggle', 'fullscreen-status',
    'ios-install-help', 'fullscreen-install', 'launch-info', 'settings'].map(id => [id, {
    addEventListener() {}, removeEventListener() {}, open:false,
    close() {this.open = false;}, showModal() {this.open = true;}
  }]));
  const document = {documentElement:{}, addEventListener() {},
    getElementById:id => elements[id], querySelector:() => ({content:'test-build'})};
  let requests = 0;
  if (supported) document.documentElement.requestFullscreen = () => {
    requests++; document.fullscreenElement = document.documentElement; return Promise.resolve();
  };
  const context = {document, navigator, Promise, setTimeout,
    window:{matchMedia:() => ({matches:false, addEventListener() {}}),
      __offline:{cc:{game:{pause() {}}}}}};
  vm.createContext(context);
  const source = read('controls.js');
  vm.runInContext(source.slice(source.indexOf('/* Native fullscreen')), context);
  return {context, elements, requests:() => requests};
}

(async () => {
  const main = read('index.html'), install = read('install.html');
  for (const html of [main, install]) {
    assert.match(html, /name="apple-mobile-web-app-capable" content="yes"/);
    assert.doesNotMatch(html, /__BUILD_VERSION__/);
    assert.match(html, /href="manifest\.[0-9a-f]{12}\.webmanifest"/);
    for (const [, ref] of html.matchAll(/(?:src|href)="([\w-]+\.[0-9a-f]{12}\.(?:js|css|webmanifest))"/g)) {
      assert(fs.existsSync(path.join(root, ref)), 'missing content-hashed resource: ' + ref);
    }
  }
  assert.match(main, /src="controls\.[0-9a-f]{12}\.js"/);
  assert.match(install, /src="install\.[0-9a-f]{12}\.js"/);
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.equal(manifest.display, 'fullscreen');
  assert.equal(manifest.orientation, 'portrait-primary');
  assert.equal(manifest.scope, './');
  assert.equal(manifest.start_url, './index.html');

  const iphone = {userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
    platform:'iPhone', maxTouchPoints:5, standalone:false};
  const browser = fullscreenContext(iphone);
  assert.equal(browser.elements['fullscreen-toggle'].disabled, true);
  assert.equal(browser.elements['fullscreen-install'].hidden, false);
  assert.match(browser.elements['fullscreen-status'].textContent, /iOS/);
  const installed = fullscreenContext({...iphone, standalone:true}, true);
  assert.equal(installed.elements['fullscreen-toggle'].textContent, '已在主屏幕模式');
  assert.equal(installed.elements['fullscreen-install'].hidden, true);
  installed.elements['fullscreen-toggle'].onclick();
  assert.equal(installed.requests(), 0, 'standalone must not request native fullscreen');
  const desktop = fullscreenContext({userAgent:'Chrome', platform:'Linux', maxTouchPoints:0}, true);
  desktop.elements.settings.open = true;
  desktop.elements['fullscreen-toggle'].onclick();
  await Promise.resolve();
  assert.equal(desktop.requests(), 1);
  assert.equal(desktop.elements['fullscreen-toggle'].textContent, '退出全屏');

  const events = {}, stored = new Map(), downloads = [];
  let skipWaiting = 0;
  const cache = {
    match:async key => stored.get(String(key))?.clone(),
    put:async (key, response) => stored.set(String(key), response.clone())
  };
  const context = {URL, Response, Request, Headers, setTimeout:fn => fn(),
    caches:{open:async () => cache},
    self:{location:{href:'https://example.invalid/game/sw.js'},
      addEventListener:(type, fn) => {events[type] = fn;},
      skipWaiting:async () => {skipWaiting++;}},
    fetch:async (input, options) => {
      const url = typeof input === 'string' ? input : input.url;
      downloads.push({url, options});
      return new Response(options?.cache === 'no-store' ? 'fresh:' + url : 'stale:' + url);
    }};
  vm.createContext(context);
  vm.runInContext(read('sw.js'), context);
  let installTask;
  events.install({waitUntil:promise => {installTask = promise;}});
  await installTask;
  assert.equal(skipWaiting, 1);
  assert(downloads.length > 15, 'versioned shell resources must also be installed');
  assert(downloads.every(item => item.options?.cache === 'no-store'));
  assert.match(await (await cache.match('https://example.invalid/game/index.html')).text(), /^fresh:/);
  let response;
  const fetchPage = async name => {
    events.fetch({request:new Request('https://example.invalid/game/' + name),
      respondWith:promise => {response = promise;}});
    return response;
  };
  await cache.put('https://example.invalid/game/install.html', new Response('old installation meta'));
  assert.match(await (await fetchPage('install.html')).text(), /^fresh:/);
  context.fetch = async () => {throw new TypeError('offline');};
  assert.match(await (await fetchPage('install.html')).text(), /^fresh:/);
  assert.match(await (await fetchPage('index.html')).text(), /^fresh:/);
  console.log('PASS fresh shell caching, installation offline fallback, hashed URLs, iOS metadata and launch state');
})().catch(error => {console.error(error); process.exitCode = 1;});
