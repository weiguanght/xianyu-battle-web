/* Text/state-only compatibility checks. Never capture or inspect media. */
const assert = require('node:assert/strict');
const {chromium} = require(process.env.PLAYWRIGHT_PATH || 'playwright-core');
const base = process.env.GAME_URL || 'http://localhost:8765/';
let browser;
let page;
async function hasComponent(name) {
  await page.waitForFunction(name=>{
    if(!window.cc?.director?.getScene())return false;
    const find=n=>n.activeInHierarchy&&(n.getComponent(name)||n.children.map(find).find(Boolean));
    return !!find(cc.director.getScene());
  },name,{timeout:30000});
  await page.waitForTimeout(800);
}
async function call(name, method) {
  return page.evaluate(({name,method})=>{
    const find=n=>n.activeInHierarchy&&(n.getComponent(name)||n.children.map(find).find(Boolean));
    const c=find(cc.director.getScene());if(!c)throw new Error('Missing '+name);
    return c[method]();
  },{name,method});
}
async function show(id, name) {
  await page.evaluate(id=>rd.UI.showDialog(id),id);
  await hasComponent(name);
}
async function hide(id) {
  await page.evaluate(id=>rd.UI.hideDialog(id),id);
  await page.waitForTimeout(300);
}
(async()=>{
  browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
  const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:1,hasTouch:false});
  page=await context.newPage();
  const errors=[],remote=[],missing=[],outside=[],api=[];
  page.on('console',m=>{
    if(m.type()==='error')errors.push(m.text());
    if(['error','warning'].includes(m.type()))console.log('CONSOLE',m.type(),m.text().slice(0,800));
  });
  page.on('pageerror',e=>{errors.push(e.stack);console.error('RUNTIME',e.stack);});
  page.on('request',r=>{
    if(!/^https?:/.test(r.url()))return;
    const url=new URL(r.url()),root=new URL(base);
    if(url.origin!==root.origin)remote.push(url.href);
    if(!url.pathname.startsWith(root.pathname))outside.push(url.href);
    if(r.method()!=='GET'||/\/api\//.test(url.href))api.push(url.href);
  });
  page.on('websocket',socket=>api.push(socket.url()));
  page.on('response',r=>{if(r.status()>=400)missing.push([r.status(),r.url()]);});
  await page.goto(base);
  await page.waitForFunction(()=>window.__offline?.started&&window.gg?.Game?._isInit&&gg.Game.player?.bagMgr?.pendingGrids?.length===5&&gg.Game.player.bagMgr.pendingGrids.every(g=>g.bindColumn?.node?.activeInHierarchy),null,{timeout:30000});
  await page.waitForTimeout(1200);
  const positions=await page.evaluate(()=>{
    const p=gg.Game.player,from=p.bagMgr.pendingGrids[0].bindColumn.node,to=p.bagMgr.gridMap.get('2_0').node;
    const camera=cc.director.getScene().getChildByName('mainGame').getChildByName('cameraRoot').getChildByName('Camera').getComponent(cc.Camera);
    const project=node=>{const v=camera.worldToScreen(node.worldPosition);return{x:v.x/devicePixelRatio,y:innerHeight-v.y/devicePixelRatio};};
    return{from:project(from),to:project(to),value:p.bagMgr.pendingGrids[0].bindColumn.data.value};
  });
  await page.mouse.move(positions.from.x,positions.from.y);await page.mouse.down();
  await page.mouse.move(positions.to.x,positions.to.y,{steps:15});await page.mouse.up();
  await page.waitForTimeout(600);
  assert.equal(await page.evaluate(()=>gg.Game.player.bagMgr.gridMap.get('2_0').bindColumn?.data.value),positions.value);
  console.log('PASS mouse deployment at DPR 1');
  await page.evaluate(()=>gg.Game.exitGame(0));await hasComponent('HomeUI');
  await show('farm:prefab/farmUI','FarmUI');
  assert.equal(await page.evaluate(()=>gg.App.DbFarm.tryUnlock(0,0)),true);
  await call('FarmUI','_onHostingBtnClick');
  assert.equal(await page.evaluate(()=>gg.App.DbFarm.isHosting()),true);
  await hide('farm:prefab/farmUI');
  console.log('PASS original farm building and free hosting reward');
  await show('equipBag:prefab/equipBagUI','EquipBagUI');
  await call('EquipBagUI','_onWeaponBookBtn');await hasComponent('WeaponBookUI');
  await hide('equipBag:prefab/weaponBookUI');await hide('equipBag:prefab/equipBagUI');
  console.log('PASS original equipment bag and weapon encyclopedia');
  await show('ranking:prefab/rankingUI','RankingUI');
  await page.waitForFunction(()=>{
    const n=rd.UI.getDialogByName('ranking:prefab/rankingUI');
    return n.getComponent('RankingUI')._rankDataCache.size>0;
  });
  await hide('ranking:prefab/rankingUI');
  console.log('PASS original ranking UI with local-only data');
  await show('subGameCommon:prefab/subGameUnitPanelUI','SubGameUnitPanelUI');
  for(let i=0;i<3;i++)await call('SubGameUnitPanelUI','videoUnlockGame');
  assert(await page.evaluate(()=>SubGameMgr.subGameData.getGameMainUnlockCnt('subGameShoot')>=3));
  await call('SubGameUnitPanelUI','onContinue');
  await page.waitForFunction(()=>window.__game?.flow&&window.__game?.hudView,null,{timeout:45000});
  await page.waitForTimeout(3000);
  await page.evaluate(()=>__game.hudView._onTapPause());
  assert.equal(await page.evaluate(()=>__game.hudView._panel.active),true);
  await page.evaluate(()=>__game.hudView._onTapResume());
  assert.equal(await page.evaluate(()=>__game.hudView._panel.active),false);
  await page.evaluate(()=>__game.hudView._onTapQuit());await hasComponent('HomeUI');
  console.log('PASS original shooting sub-game, free unlock, pause/resume and return home');
  assert.deepEqual(remote,[]);assert.deepEqual(missing,[]);assert.deepEqual(errors,[]);assert.deepEqual(outside,[]);assert.deepEqual(api,[]);
  console.log('PASS all features without external requests, missing assets or runtime errors; relative deployment paths');
  await browser.close();browser=null;
})().catch(async e=>{
  console.error(e);
  if(page)console.log('FAILURE STATE',await page.evaluate(()=>({boot:document.querySelector('#boot-status')?.textContent,started:window.__offline?.started,scene:window.cc?.director?.getScene()?.name,game:window.__game?{state:__game.flow?.state}:null})).catch(()=>null));
  await browser?.close();process.exitCode=1;
});
