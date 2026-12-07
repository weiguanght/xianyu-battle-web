/* Integration tests inspect only numeric state, text and logs. No screenshots,
 * image reads, canvas readback, video recording or media processing. */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {chromium} = require(process.env.PLAYWRIGHT_PATH || 'playwright-core');
const URL_BASE = process.env.GAME_URL || 'http://localhost:8765';
let browser;
let observedPage;
async function openOffline(page) {
  await page.evaluate(() => rd.UI.showDialog('homeActivity:prefab/setUI'));
  await page.locator('#settings-toggle').click();
}
async function closeOffline(page) {
  await page.locator('#close-settings').click();
  await page.waitForFunction(() => !cc.game.isPaused());
  await page.evaluate(() => rd.UI.hideDialog('homeActivity:prefab/setUI'));
}
async function ready(page) {
  await page.waitForFunction(() => window.__offline?.started && window.gg?.Game?._isInit && gg.Game.Data._gameState==='game_start' && gg.Game.player?.bagMgr?.pendingGrids?.length === 5 && gg.Game.player.bagMgr.pendingGrids.every(g=>g.bindColumn?.node?.activeInHierarchy), null, {timeout:30000});
  await page.waitForTimeout(1200);
}
async function readyHome(page) {
  await page.waitForFunction(() => {
    if(!window.__offline?.started || !window.cc?.director?.getScene())return false;
    const visit=n=>n.activeInHierarchy&&(n.getComponent('HomeUI')||n.children.map(visit).find(Boolean));
    const home=visit(cc.director.getScene());
    return home?._subPrefab?.activeInHierarchy && home?._startBtn?.activeInHierarchy;
  },null,{timeout:30000});
  await page.waitForTimeout(700);
}
async function drag(page, cdp, index, key) {
  const pos = await page.evaluate(({index,key}) => {
    const p = gg.Game.player;
    const from = p.bagMgr.pendingGrids[index].bindColumn.node;
    const to = p.bagMgr.gridMap.get(key).node;
    const camera = cc.director.getScene().getChildByName('mainGame').getChildByName('cameraRoot').getChildByName('Camera').getComponent(cc.Camera);
    const project = node => {const v=camera.worldToScreen(node.worldPosition);return {x:v.x/devicePixelRatio,y:innerHeight-v.y/devicePixelRatio};};
    return {from:project(from),to:project(to),value:p.bagMgr.pendingGrids[index].bindColumn.data.value};
  },{index,key});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[pos.from]});
  for(let i=1;i<=12;i++) {
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:pos.from.x+(pos.to.x-pos.from.x)*i/12,y:pos.from.y+(pos.to.y-pos.from.y)*i/12}]});
    await page.waitForTimeout(25);
  }
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await page.waitForTimeout(300);
  const placed=await page.evaluate(key=>gg.Game.player.bagMgr.gridMap.get(key).bindColumn?.data.value,key);
  if (placed === undefined) console.log('DRAG DEBUG',pos,await page.evaluate(()=>({counts:__platform.counts,canvas:[canvas.width,canvas.height],init:gg.Game._isInit,scale:[cc.view.getScaleX(),cc.view.getScaleY()]})));
  assert.equal(placed,pos.value,'touch drag must place the original card in the camp');
}
async function component(page,name) {
  return page.evaluate(name => {
    const visit = node => {if(!node.activeInHierarchy)return false;if(node.getComponent(name))return true;return node.children.some(visit);};
    return visit(cc.director.getScene());
  },name);
}
async function invoke(page,name,method) {
  return page.evaluate(({name,method})=>{
    const visit=node=>{if(!node.activeInHierarchy)return null;return node.getComponent(name)||node.children.map(visit).find(Boolean);};
    const c=visit(cc.director.getScene());if(!c)throw new Error('Missing component '+name);return c[method]();
  },{name,method});
}
(async()=>{
  browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
  const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true});
  if(process.env.TRACE_SAVE) await context.addInitScript(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value){
      if(key==='offline:model:JourneyWest') {
        let values;try{values=JSON.parse(JSON.parse(value).VALUE_TYPE).values;}catch{}
        console.log('WRITE_TRACE',JSON.stringify({coin:values?.[100],wins:values?.[50],stack:new Error().stack}));
      }
      return set.call(this,key,value);
    };
  });
  const page=await context.newPage();
  observedPage=page;
  if(process.env.TRACE_SAVE) page.on('console',m=>{if(m.text().startsWith('WRITE_TRACE'))console.log(m.text());});
  const errors=[],remote=[],missing=[],api=[];
  page.on('pageerror',e=>{errors.push(e.stack);console.error('RUNTIME',e.stack);});
  page.on('request',r=>{
    if(/^https?:/.test(r.url())&&new URL(r.url()).origin!==new URL(URL_BASE).origin)remote.push(r.url());
    if(r.method()!=='GET'||/\/api\//.test(r.url()))api.push(r.url());
  });
  page.on('websocket',socket=>api.push(socket.url()));
  page.on('response',r=>{if(r.status()>=400)missing.push([r.status(),r.url()]);});
  await page.goto(URL_BASE);await ready(page);
  if (process.env.TRACE_SAVE) await page.evaluate(() => {
    const record = label => {
      const a = gg.App.Account;
      const stored=JSON.parse(localStorage.getItem('offline:model:'+a.GameModelName)||'{}');
      console.log('SAVE_TRACE', JSON.stringify({label,coin:gg.Value.entry?.values?.[100],dirty:gg.Value.dataIsChange,init:a.isInit,model:a.GameModelName,memorycoin:JSON.parse(a._dLocalData.VALUE_TYPE||'{}').values?.[100],storedcoin:JSON.parse(stored.VALUE_TYPE||'{}').values?.[100]}));
    };
    for (const [obj,method] of [[gg.Value,'init'],[gg.Value,'saveValueType'],[gg.App.Account,'Save'],[gg.App.Account,'_loadStorage']]) {
      const original=obj[method];
      obj[method]=function(...args){record(method+' before');const r=original.apply(this,args);record(method+' after');return r;};
    }
    window.__saveTrace=record;
    record('ready');
  });
  assert.equal(await page.evaluate(()=>cc.director.getScene().name),'game');
  if (await page.evaluate(() => !!__offline.installUI)) {
    const ui = await page.evaluate(() => {
      const {Node, Label} = __offline.cc;
      const node = new Node('local-reward-test'), label = node.addComponent(Label);
      label.string = '观看视频 · 排行榜';const normalized = label.string;
      label.string = 123;const numeric = label.string;
      const ad = new Node('videoIcon');ad.active = true;
      const hidden = !ad.active, reward = node.active;
      node.destroy();ad.destroy();
      return {normalized, numeric, hidden, reward};
    });
    assert.deepEqual(ui, {normalized:'免费领取 · 本机战绩',numeric:'123',hidden:true,reward:true});
    const cleanups = await page.evaluate(() => __offline.uiCleanups);
    await page.waitForTimeout(1600);
    assert.equal(await page.evaluate(() => __offline.uiCleanups), cleanups, 'UI cleanup must not poll the scene during idle combat');
    console.log('PASS event-driven UI text/advertisement cleanup without scene polling');
  }
  const cdp=await context.newCDPSession(page);
  for(const [index,key] of ['2_0','3_0','4_0','2_1','4_1'].entries())await drag(page,cdp,index,key);
  await page.waitForFunction(()=>gg.Game.player.soldierMgr._spawnedSoldiers.size>0,null,{timeout:25000});
  if (await page.evaluate(() => !!window.__audioStats)) {
    await page.waitForFunction(() => __audioStats.plays > 0, null, {timeout:20000});
    assert(await page.evaluate(() => __audioStats.decodes > 0 && __audioStats.voices <= 24));
    console.log('PASS original audio playback through shared Web Audio transport');
  }
  console.log('PASS original mobile touch deployment and soldier spawning');
  assert.equal(await page.evaluate(()=>gg.Game.Data.speedUpIsFree),true);
  const reward=await page.evaluate(()=>{
    let count=0;const before=__offline.rewards;
    gg.App.useAdFreeTicketOut({btnType:'test'},()=>count++);
    rd.Ads.showRewardAd({success:()=>count++});
    return {count,total:__offline.rewards-before};
  });
  assert.deepEqual(reward,{count:2,total:2});
  console.log('PASS immediate, ad-free rewards and free game acceleration');
  await page.evaluate(()=>gg.Game.gameOver(true));
  await page.waitForFunction(()=>{
    const visit=n=>!!n.activeInHierarchy&&(!!n.getComponent('GameResultUI')||n.children.some(visit));
    return visit(cc.director.getScene());
  },null,{timeout:15000});
  await page.waitForTimeout(1500);
  await invoke(page,'GameResultUI','_onDoubleBtn');
  assert.equal(await page.evaluate(()=>{
    const visit=n=>n.activeInHierarchy&&(n.getComponent('GameResultUI')||n.children.map(visit).find(Boolean));return visit(cc.director.getScene())._coinReward;
  }),40);
  await invoke(page,'GameResultUI','_onConfirmBtn');
  await page.waitForFunction(()=>{
    const visit=n=>!!n.activeInHierarchy&&(!!n.getComponent('HomeUI')||n.children.some(visit));return visit(cc.director.getScene());
  },null,{timeout:15000});
  await page.waitForFunction(()=>gg.Value.getCount(__offline.ValueType.coin)>=40,null,{timeout:5000});
  const saved=await page.evaluate(()=>({coin:gg.Value.getCount(__offline.ValueType.coin),wins:gg.Value.getCount(__offline.ValueType.historyWinCnt),keys:Object.keys(localStorage)}));
  assert(saved.coin>=40,'settlement must grant the doubled local reward');
  assert(saved.keys.some(k=>k.startsWith('offline:model:')));
  if(process.env.TRACE_SAVE) {
    page.on('console',m=>{if(m.text().startsWith('SAVE_TRACE'))console.log(m.text());});
    await page.evaluate(()=>__saveTrace('before reload'));
  }
  await page.reload();
  await page.waitForFunction(()=>__offline.started&&window.gg?.Value&&gg.Value.getCount(__offline.ValueType.coin)>=40,null,{timeout:30000});
  await readyHome(page);
  assert.equal(await page.evaluate(()=>gg.Value.getCount(__offline.ValueType.coin)),saved.coin);
  console.log('PASS original result settlement and persistent local save');
  const rank=await page.evaluate(()=>gg.App.Rank.getRankInfo(__offline.RankType.normal));
  assert.equal(rank.rank.length,1);assert.equal(rank.myRank.userId,'local-player');
  console.log('PASS local-only ranking');
  await openOffline(page);
  assert(await page.locator('#settings').isVisible());
  const download=page.waitForEvent('download');await page.locator('#export-save').click();
  const exported=await download;
  assert.match(exported.suggestedFilename(),/单机存档/);
  const saveBuffer=await fs.readFile(await exported.path()); // JSON save only, not media.
  assert.equal(JSON.parse(saveBuffer).game,'xianyu-offline');
  await page.evaluate(()=>gg.Value.update([{valueType:__offline.ValueType.coin,count:17}]));
  assert.equal(await page.evaluate(()=>gg.Value.getCount(__offline.ValueType.coin)),saved.coin+17);
  page.on('dialog',dialog=>dialog.accept());
  const firstImportLoad=page.waitForEvent('load');
  await page.locator('#import-save').setInputFiles({name:'save.json',mimeType:'application/json',buffer:saveBuffer});
  await firstImportLoad;
  await readyHome(page);
  assert.equal(await page.evaluate(()=>gg.Value.getCount(__offline.ValueType.coin)),saved.coin);
  console.log('PASS save export and import without stale page overwriting imported progress');
  await openOffline(page);
  await page.locator('#import-save').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{"game":"wrong"}')});
  await page.waitForFunction(()=>document.querySelector('#cache-status').textContent.includes('导入失败'));
  assert.equal(await page.evaluate(()=>gg.Value.getCount(__offline.ValueType.coin)),saved.coin);
  console.log('PASS invalid save rejection');
  await page.locator('#cache-offline').click();
  await page.waitForFunction(()=>__offline.cacheReady||!document.querySelector('#cache-offline').disabled,null,{timeout:Number(process.env.CACHE_TIMEOUT_MS||180000)});
  assert(await page.evaluate(()=>__offline.cacheReady),await page.locator('#cache-status').textContent());
  await closeOffline(page);
  console.log('PASS save export and complete static resource cache');
  await context.setOffline(true);
  await page.reload();
  await page.waitForFunction(()=>__offline.started&&window.gg?.Value&&gg.Value.getCount(__offline.ValueType.coin)>=40,null,{timeout:30000});
  await readyHome(page);
  assert.equal(await page.evaluate(()=>gg.Value.getCount(__offline.ValueType.coin)),saved.coin);
  await invoke(page,'HomeUI','_onStartBtn');
  await ready(page);
  // Later rounds can offer expansion blocks/props. They do not deploy into an
  // already unlocked camp cell; choose an actual unit for this drag assertion.
  const unitIndex = await page.evaluate(() => gg.Game.player.bagMgr.pendingGrids.findIndex(g => {
    const data = g.bindColumn?.data;
    return data && !data.isInteractionLocked && data.type < (__offline.SoldierType?.block || 4);
  }));
  assert(unitIndex >= 0, 'offline round must offer a deployable unit');
  await drag(page,cdp,unitIndex,'2_0');
  console.log('PASS full browser reload, save restore and playable combat while offline');
  await openOffline(page);
  const resetLoad=page.waitForEvent('load');
  await page.locator('#reset-save').click();await resetLoad;
  await ready(page);
  assert.equal(await page.evaluate(()=>gg.Value.getCount(__offline.ValueType.coin)),0);
  assert.equal(await page.evaluate(()=>gg.Value.getCount(__offline.ValueType.historyWinCnt)),0);
  console.log('PASS clearing local progress without outgoing page restoring the old save');
  await openOffline(page);
  const importLoad=page.waitForEvent('load');
  await page.locator('#import-save').setInputFiles({name:'restore.json',mimeType:'application/json',buffer:saveBuffer});
  await importLoad;await readyHome(page);
  assert.equal(await page.evaluate(()=>gg.Value.getCount(__offline.ValueType.coin)),saved.coin);
  console.log('PASS offline import and restore after reset');
  assert.deepEqual(remote,[],'no external request should be issued');
  assert.deepEqual(api,[],'no API or WebSocket request should be issued');
  assert.deepEqual(missing,[],'all requested files must exist');
  assert.deepEqual(errors,[],'no runtime exception should occur');
  console.log('PASS no backend API, external requests, missing assets or runtime errors');
  await browser.close();browser=null;
})().catch(async error=>{
  console.error(error);
  if(observedPage) console.log('FAILURE STATE',await observedPage.evaluate(()=>({
    boot:document.querySelector('#boot-status')?.textContent,started:window.__offline?.started,
    cache:document.querySelector('#cache-status')?.textContent,
    scene:window.cc?.director?.getScene()?.name,coin:window.gg?.Value?.getCount(window.__offline?.ValueType?.coin),
    valueType:window.__offline?.ValueType?.coin,keys:Object.keys(localStorage),
    account:localStorage.getItem('offline:model:JourneyWest')?.slice(0,900)
  })).catch(()=>null));
  await browser?.close();process.exitCode=1;
});
