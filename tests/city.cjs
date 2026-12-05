/* Real registered entry/level buttons, numeric state and network errors only.
 * Never take screenshots, inspect media, or read canvas pixels. */
const assert = require('node:assert/strict');
const {chromium} = require(process.env.PLAYWRIGHT_PATH || 'playwright-core');
const base = process.env.GAME_URL || 'http://localhost:8765/';
let browser, page;
const observe = p => {
  const log = {errors:[], missing:[], outside:[], requests:[]};
  p.on('pageerror', e => {log.errors.push(e.stack); console.error('RUNTIME', e.stack);});
  p.on('response', r => {if (r.status() >= 400) log.missing.push([r.status(), r.url()]);});
  p.on('request', r => {
    if (!/^https?:/.test(r.url())) return;
    log.requests.push(r.url());
    const url = new URL(r.url()), root = new URL(base);
    if (url.origin !== root.origin || !url.pathname.startsWith(root.pathname) || r.method() !== 'GET') log.outside.push(r.url());
  });
  return log;
};
async function home() {
  await page.waitForFunction(() => {
    const cc = window.__offline?.cc;
    if (!cc?.director.getScene()) return false;
    const find = n => n.activeInHierarchy && (n.getComponent('HomeUI') || n.children.map(find).find(Boolean));
    const h = find(cc.director.getScene());
    return h?._subPrefab?.activeInHierarchy && h?._startBtn?.activeInHierarchy;
  }, null, {timeout:90000});
}
async function initialHome() {
  console.log('CHECK initial main game');
  await page.goto(base);
  await page.waitForFunction(() => __offline.started && window.gg?.Game?._isInit &&
    gg.Game.player?.bagMgr?.pendingGrids?.length === 5 &&
    gg.Game.player.bagMgr.pendingGrids.every(g => g.bindColumn?.node?.activeInHierarchy), null, {timeout:90000});
  // Allow asynchronous tutorial/start effects to finish before exitGame removes
  // the main map bundle. That race is not part of this shooting-game transition.
  await page.waitForTimeout(2000);
  await page.evaluate(() => gg.Game.exitGame(0));
  await home();
  console.log('CHECK home ready');
}
async function select(level) {
  console.log('CHECK select', level);
  await home();
  await page.evaluate(() => {
    const find = n => n.activeInHierarchy && (n.getComponent('HomeUI') || n.children.map(find).find(Boolean));
    const h = find(__offline.cc.director.getScene());
    const button = n => n.name === 'subGameBtn' ? n : n.children.map(button).find(Boolean);
    const b = button(h.node); b.emit('click', b.getComponent(__offline.cc.Button));
  });
  await page.waitForFunction(() => {
    const find = n => n.activeInHierarchy && (n.getComponent('SubGameUnitPanelUI') || n.children.map(find).find(Boolean));
    return !!find(__offline.cc.director.getScene());
  });
  await page.evaluate(async level => {
    const find = (n, name) => n.activeInHierarchy && (n.getComponent(name) || n.children.map(child => find(child, name)).find(Boolean));
    const panel = find(__offline.cc.director.getScene(), 'SubGameUnitPanelUI');
    while (SubGameMgr.subGameData.getGameMainUnlockCnt('subGameShoot') < 3) {
      const b = rd.Utils.getNodeByName(panel.node, 'unlockBtn'); b.emit('click', b.getComponent(__offline.cc.Button));
      await new Promise(resolve => setTimeout(resolve, 450));
    }
    const item = n => n.activeInHierarchy && (n.getComponent('SubGameLevelItem')?.level === level ? n.getComponent('SubGameLevelItem') : n.children.map(item).find(Boolean));
    const c = item(panel.node);
    if (c.unlockLevelBtn.active) c.unlockLevelBtn.emit('click', c.unlockLevelBtn.getComponent(__offline.cc.Button));
    await new Promise(resolve => setTimeout(resolve, 450));
    const b = c.normalStartBtn.active ? c.normalStartBtn : c.videoStartBtn;
    if (!b.activeInHierarchy) throw new Error('Inactive level button');
    b.emit('click', b.getComponent(__offline.cc.Button));
  }, level);
}
async function ready(level) {
  await page.waitForFunction(level => __offline.subgame.status === 'ready' &&
    window.__game?.flow.levelIdx === level - 1 && __game.sceneView.node.activeInHierarchy &&
    document.querySelector('#city-loading').hidden, level, {timeout:90000});
  assert.equal(await page.evaluate(() => rd.UI._dialogDict.has('subGameCommon:prefab/subGameUnitPanelUI')), false);
  const time = await page.evaluate(() => __game.flow._waveT);
  await page.waitForTimeout(500);
  assert(await page.evaluate(time => __game.flow._waveT > time, time), 'battle must actually tick');
  assert(await page.evaluate(() => __game.flow.monsters.length > 0));
  const pos = await page.evaluate(() => {
    const root = __game.sceneView.node.parent;
    const camera = root.getChildByName('Camera').getComponent(__offline.cc.Camera);
    const v = camera.worldToScreen(__game.sceneView.node.worldPosition);
    return {x:v.x/devicePixelRatio,y:innerHeight-v.y/devicePixelRatio};
  });
  const before = await page.evaluate(() => __game.flow.carX);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', {type:'touchStart',touchPoints:[pos]});
  for (let i=1;i<=6;i++) await cdp.send('Input.dispatchTouchEvent', {type:'touchMove',touchPoints:[{x:pos.x + i*12,y:pos.y}]});
  await cdp.send('Input.dispatchTouchEvent', {type:'touchEnd',touchPoints:[]});
  await cdp.detach();
  assert(await page.evaluate(before => __game.flow.carX > before, before), 'real touch drag must move archers');
  await page.evaluate(() => __game.hudView._onTapPause());
  assert.equal(await page.evaluate(() => __game.flow.state), 2);
  await page.evaluate(() => __game.hudView._onTapResume());
  assert.equal(await page.evaluate(() => __game.flow.state), 1);
  // Exercise the ACTUAL loaded battle model and module-boundary HP hooks, not
  // just the standalone formula. The isolated model does not alter this run.
  const health = await page.evaluate(level => {
    const balancing = __offline.subgame.balance, cfg = __offline.subgame.battle;
    const plan = balancing.plans[level-1], model = new __game.flow.constructor();
    model.start(level-1);
    const boss = cfg.LEVELS[level-1].waves.filter(w=>w.count===1).at(-1);
    model.monstersKilled = plan.startKills-1;
    model._spawnMonster(boss.monsterId,1,0,1,boss.hp);
    const enemy = model.monsters.at(-1), before = enemy.maxHp;
    model._damageMonster(enemy,Math.floor(boss.hp*0.25),false);
    const wounded = enemy.hp;
    model._spawnMonster(1,1,0,1,1);
    model._damageMonster(model.monsters.at(-1),1,false);
    const after = enemy.maxHp, hpAfter = enemy.hp;
    model._spawnMonster(boss.monsterId,1,0,1,boss.hp);
    const spawned = model.monsters.at(-1).maxHp;
    const kills = model.monstersKilled;
    model._damageMonster(enemy,1,false);
    const unchanged = enemy.maxHp;
    model.start(level-1);
    model._spawnMonster(boss.monsterId,1,0,1,boss.hp);
    return {before,after,hpAfter,wounded,spawned,unchanged,retry:model.monsters.at(-1).maxHp,
      expected:balancing.enemyHp(level-1,boss.monsterId,boss.hp),kills,startKills:plan.startKills,
      progress:plan.startProgress,total:plan.total,baseHp:model.hp};
  },level);
  assert.equal(health.progress,[0.25,0.15,0.7][level-1]);
  assert.equal(health.kills,health.startKills);
  assert(health.after < health.before);
  assert.equal(health.after,health.expected); assert.equal(health.spawned,health.expected);
  assert.equal(health.unchanged,health.expected); assert.equal(health.retry,health.before);
  assert.equal(health.hpAfter,Math.min(health.wounded,Math.max(1,Math.ceil(health.after*health.wounded/health.before))));
  assert.equal(health.baseHp,5);
}
async function quit() {
  await page.evaluate(() => __game.hudView._onTapQuit());
  await home();
  assert.equal(await page.evaluate(() => window.__game), null);
}
(async () => {
  browser = await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {})});
  const options = {viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true};
  const context = await browser.newContext(options);
  page = await context.newPage();
  const normal = observe(page);
  await initialHome();
  assert.equal(normal.requests.some(url => url.endsWith('/subgame-data.js')), false, 'city metadata must stay lazy');
  for (const level of [1,2,3,1]) {
    const started = Date.now();
    await select(level); await ready(level); await quit();
    console.log('PASS original city level, real buttons/touch, battle ticks, pause/resume and exit', level, Date.now()-started + 'ms');
  }
  assert.equal(normal.requests.filter(url => url.endsWith('/subgame-data.js')).length, 1);
  assert.deepEqual(normal.errors, []); assert.deepEqual(normal.missing, []); assert.deepEqual(normal.outside, []);
  // The used city assets and metadata are already cached by the service worker.
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  await page.waitForFunction(() => {
    const scene = window.__offline?.cc?.director.getScene();
    if (!window.__offline?.started || !scene) return false;
    const find = n => n.activeInHierarchy && (n.getComponent('HomeUI') || n.children.map(find).find(Boolean));
    return find(scene)?._subPrefab?.activeInHierarchy ||
      (window.gg?.Game?._isInit && gg.Game.player?.bagMgr?.pendingGrids?.length === 5 && gg.Game.player.bagMgr.pendingGrids.every(g=>g.bindColumn?.node?.activeInHierarchy));
  }, null, {timeout:90000});
  // Exiting a fresh tutorial without winning does not mark it completed. On
  // reload that original tutorial starts again; leave it before opening Home.
  if (await page.evaluate(() => gg.Game.Data._gameState === 'game_start')) {
    await page.waitForTimeout(1500);
    await page.evaluate(() => gg.Game.exitGame(0));
  }
  await home();
  await select(2); await ready(2); await quit();
  console.log('PASS offline browser restart and city level 2 with retained unlock/save');
  await context.close();

  // Block service workers so the controlled failures cannot hit a warm cache.
  const broken = await browser.newContext({...options,serviceWorkers:'block'});
  page = await broken.newPage();
  const failures = observe(page);
  await initialHome();
  const script = '**/subgame-data.js';
  await page.route(script, route => route.abort('failed'));
  await select(1);
  await page.waitForFunction(() => __offline.subgame.status === 'error');
  assert(await page.locator('#city-retry').isVisible());
  assert.match(await page.locator('#city-loading-detail').textContent(), /资源索引|subgame-data/);
  assert.equal(await page.evaluate(() => window.__game), null);
  await page.unroute(script);
  const bundleScript = '**/assets/subGameShoot/index.*.js';
  await page.route(bundleScript, route => route.abort('failed'));
  await page.locator('#city-retry').click();
  await page.waitForFunction(() => __offline.subgame.status === 'error', null, {timeout:45000});
  assert.match(await page.locator('#city-loading-detail').textContent(), /prefab\/Canvas/);
  await page.unroute(bundleScript);
  await page.locator('#city-retry').click(); await ready(1); await quit();
  console.log('PASS failed metadata/bundle scripts, visible errors, uncached retries and successful startup');

  // Inject a structural prefab failure after Canvas creation, where the old
  // GameEntry.onLoad ignored its rejected assemble Promise.
  await page.evaluate(() => {
    const U = __offline.subgame.dependencies.Util;
    window.__goodCityLoad = U.loadAsset;
    U.loadAsset = function(bundle,path,type) {
      if (path === 'battle_scene/battle_scene') return Promise.reject(new Error('测试：关卡结构资源加载失败'));
      return __goodCityLoad.call(this,bundle,path,type);
    };
  });
  await select(2);
  await page.waitForFunction(() => __offline.subgame.status === 'error');
  assert.match(await page.locator('#city-loading-detail').textContent(), /关卡结构/);
  await page.evaluate(() => {__offline.subgame.dependencies.Util.loadAsset = __goodCityLoad;});
  await page.locator('#city-back').click(); await home();
  await select(3); await ready(3); await quit();
  console.log('PASS rejected original assembly cleanup, back home and fresh next-level entry');

  // A slow old request must not resurrect a cancelled Canvas after returning.
  await page.evaluate(() => {
    const U = __offline.subgame.dependencies.Util;
    U.loadAsset = async function(bundle,path,type) {
      const asset = await __goodCityLoad.call(this,bundle,path,type);
      if (path === 'prefab/Canvas') await new Promise(resolve => setTimeout(resolve,1000));
      return asset;
    };
  });
  await select(1);
  await page.locator('#city-back').click(); await home();
  await page.waitForTimeout(1500);
  assert.equal(await page.evaluate(() => window.__game), null);
  assert.equal(await page.evaluate(() => __offline.subgame.status), 'idle');
  assert.equal(await page.evaluate(() => __offline.cc.director.getScene().children.filter(n=>n.name === 'Canvas').length), 1);
  await page.evaluate(() => {__offline.subgame.dependencies.Util.loadAsset = __goodCityLoad;});
  await select(1); await ready(1); await quit();
  console.log('PASS cancellation, no late Canvas resurrection and clean retry');

  await page.evaluate(() => {
    __offline.subgame.idleTimeoutMs = 300;
    const U = __offline.subgame.dependencies.Util;
    U.loadAsset = async function(bundle,path,type) {
      const asset = await __goodCityLoad.call(this,bundle,path,type);
      if (path === 'prefab/Canvas') await new Promise(resolve => setTimeout(resolve,2000));
      return asset;
    };
  });
  await select(2);
  await page.waitForFunction(() => __offline.subgame.status === 'error');
  assert.match(await page.locator('#city-loading-detail').textContent(), /无进展/);
  await page.evaluate(() => {
    __offline.subgame.idleTimeoutMs = 30000;
    __offline.subgame.dependencies.Util.loadAsset = __goodCityLoad;
  });
  // Retry before the old delayed request finishes: it must not destroy the new game.
  await page.locator('#city-retry').click(); await ready(2);
  await page.waitForTimeout(1500);
  assert.equal(await page.evaluate(() => __offline.subgame.status), 'ready');
  await quit();
  console.log('PASS stalled-load timeout and immediate retry without stale async resurrection');
  assert.deepEqual(failures.errors, []); assert.deepEqual(failures.missing, []); assert.deepEqual(failures.outside, []);
  await browser.close(); browser = null;
})().catch(async error => {
  console.error(error);
  if (page) console.log('FAILURE STATE', await page.evaluate(() => ({status:window.__offline?.subgame?.status,
    error:window.__offline?.subgame?.error,detail:document.querySelector('#city-loading-detail')?.textContent,
    roots:window.__offline?.cc?.director.getScene()?.children.map(n=>[n.name,n.active]),
    game:window.__game ? {level:__game.flow.levelIdx,state:__game.flow.state} : null})).catch(()=>null));
  await browser?.close(); process.exitCode = 1;
});
