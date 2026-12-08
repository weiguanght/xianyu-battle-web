/* Real original game state, DOM, JSON and HTTP status only. No screenshots,
 * canvas pixels or media inspection; deployment uses real touch events. */
const assert = require('node:assert/strict'), fs = require('node:fs/promises');
const {chromium} = require(process.env.PLAYWRIGHT_PATH || 'playwright-core');
const base = process.env.GAME_URL || 'http://localhost:8765/';
const defaults = {customGrid:false,gridCount:28,heroesOnly:false,recruitMode:'hero',customLevel:false,recruitLevel:1};
const all = {...defaults,customGrid:true,heroesOnly:true,customLevel:true,recruitLevel:5};
let browser,page,cdp;
async function battle() {
  await page.waitForFunction(()=>window.__offline?.started && window.gg?.Game?._isInit && gg.Game._inGame
    && gg.Game.player.bagMgr.pendingGrids.every(g=>g.bindColumn?.node.activeInHierarchy),null,{timeout:30000});
  await page.waitForTimeout(1200);
}
async function home() {
  await page.waitForFunction(()=>[...window.rd?.UI?._dialogDict?.values()||[]].some(n=>n.name==='homeUI'&&n.activeInHierarchy),null,{timeout:30000});
  await page.waitForTimeout(700);
  await page.evaluate(()=>{for(const [key,n] of rd.UI._dialogDict) if(n.name==='luckShopUI') rd.UI.hideDialog(key);});
  await page.locator('#rank-toggle').waitFor({state:'visible'});
  await page.waitForTimeout(600);
}
async function loaded() {
  await page.waitForFunction(()=>window.__offline?.started && ([...window.rd?.UI?._dialogDict?.values()||[]].some(n=>n.name==='homeUI'&&n.activeInHierarchy)
    || window.gg?.Game?._isInit && gg.Game._inGame),null,{timeout:30000});
  if(await page.evaluate(()=>gg.Game._inGame)) {await battle();await page.evaluate(()=>gg.Game.exitGame(0));}
  await home();
}
async function start() {
  await page.evaluate(()=>{const find=n=>n.activeInHierarchy&&(n.getComponent('HomeUI')||n.children.map(find).find(Boolean));find(cc.director.getScene())._onStartBtn();});
  await battle();
}
async function exit() {await page.evaluate(()=>gg.Game.exitGame(0));await home();}
async function openSettings() {await page.evaluate(()=>rd.UI.showDialog('homeActivity:prefab/setUI'));await page.click('#settings-toggle');}
async function closeSettings() {
  await page.click('#close-settings');await page.evaluate(()=>rd.UI.hideDialog('homeActivity:prefab/setUI'));
  await page.waitForFunction(()=>!cc.game.isPaused());await page.waitForTimeout(600);
}
async function settings(value) {
  await openSettings();
  for(const [key,id] of [['customGrid','cheat-custom-grid'],['heroesOnly','cheat-heroes-only'],['customLevel','cheat-custom-level']]) await page.locator('#'+id).setChecked(value[key]);
  if(value.customGrid) await page.fill('#cheat-grid-count',String(value.gridCount));
  if(value.heroesOnly) await page.selectOption('#cheat-recruit-mode',value.recruitMode);
  if(value.customLevel) await page.fill('#cheat-recruit-level',String(value.recruitLevel));
  await page.click('#save-cheats');assert.match(await page.textContent('#cheats-status'),/已保存/);
  await closeSettings();
}
async function numeric() {
  return page.evaluate(()=>{
    const grid=b=>({open:b.grids.length,keys:[...b.gridMap.keys()].sort(),locked:b.unLockMapGrids.length,obstacles:b.obstacleMapGrids.length});
    return {player:grid(gg.Game.player.bagMgr),ai:grid(gg.Game.aiPlayer.bagMgr),rows:gg.Game.player.bagMgr._shopData,
      columns:gg.Game.player.bagMgr.pendingGrids.map(g=>({id:g.bindColumn.data.value,lv:g.bindColumn.data.lv,type:g.bindColumn.data.type,exp:g.bindColumn.data.exp}))};
  });
}
async function refresh(data) {
  await page.waitForFunction(()=>!gg.Game.player.bagMgr._isShopRefreshing);
  await page.evaluate(data=>gg.Game.player.bagMgr.refreshBagShop(data),data || null);
  await page.waitForTimeout(1300);
  await page.waitForFunction(()=>!gg.Game.player.bagMgr._isShopRefreshing);
  return numeric();
}
async function drag(index,key,fromKey) {
  const pos=await page.evaluate(({index,key,fromKey})=>{
    const bag=gg.Game.player.bagMgr, column=fromKey?bag.gridMap.get(fromKey).bindColumn:bag.pendingGrids[index].bindColumn;
    const camera=cc.director.getScene().getChildByName('mainGame').getChildByName('cameraRoot').getChildByName('Camera').getComponent(cc.Camera);
    const project=node=>{const v=camera.worldToScreen(node.worldPosition);return {x:v.x/devicePixelRatio,y:innerHeight-v.y/devicePixelRatio};};
    return {from:project(column.node),to:project(bag.gridMap.get(key).node),id:column.data.value};
  },{index,key,fromKey});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[pos.from]});
  for(let i=1;i<=12;i++) {
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:pos.from.x+(pos.to.x-pos.from.x)*i/12,y:pos.from.y+(pos.to.y-pos.from.y)*i/12}]});
    await page.waitForTimeout(25);
  }
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await page.waitForTimeout(400);
  assert.equal(await page.evaluate(key=>gg.Game.player.bagMgr.gridMap.get(key).bindColumn?.data.value,key),pos.id,'real touch must deploy the complete hero');
  return pos.id;
}
async function deploy(lv,key='2_0',moveKey='3_0') {
  await page.evaluate(()=>{
    const col=gg.Game.player.bagMgr.pendingGrids[0].bindColumn, original=col.battleColumn._defaultCreateTrigger;
    window.__heroTriggerColumn=col.battleColumn;window.__heroTriggerOriginal=original;
    window.__heroTriggers=0;col.battleColumn._defaultCreateTrigger=function(...args){__heroTriggers++;return original.apply(this,args);};
  });
  const id=await drag(0,key);
  await page.waitForFunction(id=>[...gg.Game.player.soldierMgr._spawnedSoldiers].some(n=>n.getComponent('SoldierBase')?._initData.id===id),id,{timeout:20000});
  const data=await page.evaluate(({id,key})=>{
    const d=gg.Game.player.bagMgr.gridMap.get(key).bindColumn.data;
    const s=[...gg.Game.player.soldierMgr._spawnedSoldiers].map(n=>n.getComponent('SoldierBase')).find(s=>s?._initData.id===id);
    return {id:s._initData.id,lv:s._initData.lv,atk:s._initData.atk,columnAtk:d.atk,maxHp:s.maxHp,
      configuredHp:d.table.compose[d.lv-1].hp,exp:d.exp,unlocked:gg.Game.player.soldierMgr._compHeroSet.has(id),triggers:__heroTriggers};
  },{id,key});
  assert.equal(data.id,id);assert.equal(data.lv,lv);assert.equal(data.atk,data.columnAtk);
  assert.equal(data.maxHp,data.configuredHp);assert(data.maxHp>0&&data.atk>0);assert.equal(data.unlocked,true);assert.equal(data.triggers,1);
  if(moveKey) await drag(0,moveKey,key);assert.equal(await page.evaluate(()=>__heroTriggers),1,'moving the hero does not repeat the initial spawn');
  await page.evaluate(()=>{__heroTriggerColumn._defaultCreateTrigger=__heroTriggerOriginal;delete window.__heroTriggerColumn;delete window.__heroTriggerOriginal;});
  return data;
}
(async()=>{
  browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
  const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true});
  page=await context.newPage();cdp=await context.newCDPSession(page);
  const errors=[],missing=[],remote=[],api=[];
  page.on('pageerror',e=>{errors.push(e.stack);console.error('RUNTIME',e.stack);});
  page.on('console',m=>{if(m.type()==='error') errors.push(m.text());});
  page.on('response',r=>{if(r.status()>=400) missing.push([r.status(),r.url()]);});
  page.on('request',r=>{if(/^https?:/.test(r.url())&&new URL(r.url()).origin!==new URL(base).origin) remote.push(r.url());if(r.method()!=='GET'||/\/api\//.test(r.url())) api.push(r.url());});
  page.on('dialog',d=>d.accept());
  await page.goto(base);await battle();assert.deepEqual(await page.evaluate(()=>__offline.cheats.getSettings()),defaults);
  const tutorial=await numeric();assert.equal(tutorial.player.open,5);assert.equal(tutorial.ai.open,5);
  await exit();await openSettings();
  assert.equal(await page.locator('#cheat-custom-grid').isChecked(),false);assert.equal(await page.locator('#cheat-recruit-level').isDisabled(),true);
  assert.equal(await page.locator('#cheat-grid-count').isDisabled(),true);assert.equal(await page.locator('#cheat-recruit-mode').isDisabled(),true);
  await page.check('#cheat-custom-grid');await page.check('#cheat-heroes-only');await page.check('#cheat-custom-level');await page.fill('#cheat-recruit-level','5');
  await page.fill('#cheat-grid-count','8');await page.selectOption('#cheat-recruit-mode','singleHero');
  await closeSettings();assert.deepEqual(await page.evaluate(()=>__offline.cheats.getSettings()),defaults,'cancel retains settings');
  const before=await page.evaluate(()=>({values:[52,53,54,55,56,57,70,71,100,101,102,103,104,105,106].map(id=>gg.Value.getCount(id)),skills:__offline.sandbox.getLoadout()}));
  await settings(all);
  const after=await page.evaluate(()=>({values:[52,53,54,55,56,57,70,71,100,101,102,103,104,105,106].map(id=>gg.Value.getCount(id)),skills:__offline.sandbox.getLoadout()}));
  assert.deepEqual(after,before,'saving switches does not fill resources, alter rank/history, skills or unlock heroes');
  await start();const full=await numeric();assert.equal(full.player.open,28);assert.equal(full.player.locked,0);assert.equal(full.player.obstacles,0);
  assert(full.player.keys.includes('0_0')&&full.player.keys.includes('6_3'));assert.deepEqual(full.ai,tutorial.ai,'first-save tutorial AI map unchanged');
  assert(full.columns.every(d=>d.type===3&&d.lv===5&&d.exp===160));
  console.log('PASS real 7×4 first-save opening, AI isolation and five complete level-5 heroes');
  console.log('PASS complete hero level-5 touch deployment and original combat stats',await deploy(5));
  await settings(defaults); // Current round must keep its original snapshot.
  const paid=await page.evaluate(()=>{
    const bag=gg.Game.player.bagMgr,V=bag.buyConsume.valueType,cost=-bag.buyConsume.count;
    gg.Game.player.service.update([{valueType:V,count:100}]);const before=gg.Game.player.service.getCount(V);
    bag.tryBuyShop();return {cost,delta:before-gg.Game.player.service.getCount(V)};
  });assert.equal(paid.delta,paid.cost,'original recruitment cost is still paid');
  await page.waitForTimeout(1300);assert((await numeric()).columns.every(d=>d.type===3&&d.lv===5));assert.equal((await numeric()).player.open,28);
  const seen=new Set(full.rows.map(r=>r[0]));
  for(let i=0;i<30&&seen.size<13;i++) {const n=await refresh();assert(n.columns.every(d=>d.type===3&&d.lv===5));n.rows.forEach(r=>seen.add(r[0]));}
  assert.equal(seen.size,13);console.log('PASS all 13 recruitable heroes, repeat refresh, original cost and unchanged current-round snapshot');
  await exit();await start();const restored=await numeric();assert.deepEqual(restored.player,tutorial.player);assert.deepEqual(restored.ai,tutorial.ai);
  assert(restored.columns.every(d=>d.type===1&&d.lv===1));await exit();
  // High-rank map has original obstacles; establish its baseline with no cheats.
  await page.evaluate(()=>__offline.rank.saveMatchSettings({playerRank:14,opponentRank:18}));await start();const baseline=await numeric();await exit();
  await settings({...defaults,customGrid:true});await start();const gridOnly=await numeric();
  assert.equal(gridOnly.player.open,28);assert.equal(gridOnly.player.obstacles,0);assert.deepEqual(gridOnly.ai,baseline.ai);
  assert(gridOnly.columns.some(d=>d.type!==3));await exit();
  // This test deliberately starts more rounds than a fresh save's energy can
  // fund. Top up only test-context energy; retain the original start cost.
  await page.evaluate(()=>gg.Value.update([{valueType:104,count:100}]));
  for(const count of [1,2,7,8,14,27]) {
    const selected={...all,gridCount:count};await settings(selected);await start();const n=await numeric();
    assert.equal(n.player.open,count);assert.equal(n.player.keys.length,count);assert.equal(n.player.locked,28-count);assert.equal(n.player.obstacles,0);
    assert(n.player.keys.includes('3_0'));assert.deepEqual(n.ai,baseline.ai);
    if(count===1) console.log('PASS one-cell entrance still supports original full-hero combat',await deploy(5,'3_0',null));
    await exit();
  }
  console.log('PASS exact 1/2/7/8/14/27/28-cell opening sizes and original AI map/obstacles');
  for(const lv of [1,3,5]) {
    await settings({...defaults,customLevel:true,recruitLevel:lv});await start();
    const n=await refresh([[11,2],[201,2],[301,2],[501,2],[502,2]]);
    assert.deepEqual(n.player,baseline.player);assert.deepEqual(n.ai,baseline.ai);
    assert.deepEqual(n.rows,[[11,lv],[201,lv],[301,lv],[501,2],[502,2]]);
    assert.deepEqual(n.columns.map(d=>d.lv),[lv,lv,lv,2,2]);await exit();
  }
  for(const lv of [1,3]) {
    await settings({...defaults,heroesOnly:true,customLevel:lv!==1,recruitLevel:lv});await start();
    const n=await numeric();assert.deepEqual(n.player,baseline.player);assert.deepEqual(n.ai,baseline.ai);assert(n.columns.every(d=>d.type===3&&d.lv===lv));
    console.log(`PASS complete hero level-${lv} touch deployment and original combat stats`,await deploy(lv));await exit();
  }
  // Only letters are recruited in single-character mode. Place a known pair
  // horizontally using real touch; the ORIGINAL spelling logic creates a hero.
  const letters={...all,gridCount:9,recruitMode:'singleHero',recruitLevel:3};
  await settings(letters);await start();const letterStart=await numeric();assert.equal(letterStart.player.open,9);
  assert(letterStart.columns.every(d=>d.type===2&&d.lv===3&&d.exp===20));assert.deepEqual(letterStart.ai,baseline.ai);
  await page.waitForFunction(()=>!gg.Game.player.bagMgr._isShopRefreshing);
  await page.evaluate(()=>{const original=Math.random;Math.random=()=>0;try {gg.Game.player.bagMgr.refreshBagShop();} finally {Math.random=original;}});
  await page.waitForTimeout(1300);assert.deepEqual((await numeric()).rows,[[202,3],[203,3],[204,3],[205,3],[206,3]]);
  await drag(1,'2_0');assert.equal(await page.evaluate(()=>gg.Game.player.soldierMgr._compHeroSet.size),0,'single letter must not unlock or spawn a complete hero');
  await drag(2,'3_0');
  await page.waitForFunction(()=>[...gg.Game.player.soldierMgr._spawnedSoldiers].some(n=>n.getComponent('SoldierBase')?._initData.id===302),null,{timeout:20000});
  const composed=await page.evaluate(()=>{
    const d=gg.Game.player.bagMgr.gridMap.get('2_0').bindColumn.data.linkColumn.data;
    const s=[...gg.Game.player.soldierMgr._spawnedSoldiers].map(n=>n.getComponent('SoldierBase')).find(s=>s?._initData.id===302);
    return {id:d.value,lv:d.lv,exp:d.exp,group:d.heroGroup.size,unitLv:s._initData.lv,atk:s._initData.atk,columnAtk:d.atk,hp:s.maxHp,configuredHp:d.table.compose[d.lv-1].hp};
  });
  assert.equal(composed.id,302);assert.equal(composed.lv,3);assert.equal(composed.exp,40);assert.equal(composed.group,2);
  assert.equal(composed.unitLv,3);assert.equal(composed.atk,composed.columnAtk);assert.equal(composed.hp,composed.configuredHp);
  // Changes made during a round do not alter its count or recruitment mode.
  await settings(all);const unchanged=await refresh();assert.equal(unchanged.player.open,9);assert(unchanged.columns.every(d=>d.type===2&&d.lv===3));
  await exit();await start();assert.equal((await numeric()).player.open,28);assert((await numeric()).columns.every(d=>d.type===3&&d.lv===5));await exit();
  console.log('PASS only-single-letter recruitment, original touch spelling/combat, and mode/count changes delayed to next round');
  await page.evaluate(()=>{
    gg.App.Account.saveValueByKey('DbOfflineGameplayCheats',{fullGrid:true,heroesOnly:true,customLevel:true,recruitLevel:5});
    gg.App.Account.Save();__offline.flushSaves();
  });
  await page.reload();await loaded();assert.deepEqual(await page.evaluate(()=>__offline.cheats.getSettings()),all,'old saves retain maximum count and complete-hero mode');
  const saved={...all,gridCount:12,recruitMode:'singleHero',recruitLevel:3};
  await settings(saved);await page.reload();await loaded();assert.deepEqual(await page.evaluate(()=>__offline.cheats.getSettings()),saved);
  await openSettings();const download=page.waitForEvent('download');await page.click('#export-save');const buffer=await fs.readFile(await (await download).path());
  assert.equal(JSON.parse(buffer).game,'xianyu-offline');await closeSettings();await settings(defaults);await openSettings();
  const imported=page.waitForEvent('load');await page.locator('#import-save').setInputFiles({name:'save.json',mimeType:'application/json',buffer});await imported;await loaded();
  assert.deepEqual(await page.evaluate(()=>__offline.cheats.getSettings()),saved);
  await openSettings();await page.click('#cache-offline');await page.waitForFunction(()=>__offline.cacheReady||!document.getElementById('cache-offline').disabled,null,{timeout:180000});
  assert.equal(await page.evaluate(()=>__offline.cacheReady),true);await closeSettings();
  await context.setOffline(true);await page.reload();await loaded();assert.deepEqual(await page.evaluate(()=>__offline.cheats.getSettings()),saved);
  await start();assert((await numeric()).columns.every(d=>d.type===2&&d.lv===3));assert.equal((await numeric()).player.open,12);await exit();
  await openSettings();const reset=page.waitForEvent('load');await page.click('#reset-save');await reset;await battle();
  assert.deepEqual(await page.evaluate(()=>__offline.cheats.getSettings()),defaults);assert.deepEqual((await numeric()).player,tutorial.player);
  assert((await numeric()).columns.every(d=>d.type===1&&d.lv===1));
  assert.deepEqual(errors,[]);assert.deepEqual(missing,[]);assert.deepEqual(remote,[]);assert.deepEqual(api,[]);
  console.log('PASS custom count and recruit mode, old-save migration, reload/export/import, full offline play and reset with no HTTP/runtime errors');
  await browser.close();browser=null;
})().catch(async error=>{
  console.error(error);if(page) console.log('FAILURE STATE',await page.evaluate(()=>({s:window.__offline?.cheats?.ready?__offline.cheats.getSettings():null,
    home:window.__offline?.menuUI?.isHome(),paused:window.cc?.game.isPaused(),inGame:window.gg?.Game?._inGame,
    status:document.getElementById('cheats-status').textContent,rows:window.gg?.Game?.player?.bagMgr?._shopData,
    dialogs:[...window.rd?.UI?._dialogDict?.values()||[]].filter(n=>n.activeInHierarchy).map(n=>n.name)})).catch(()=>null));
  await browser?.close();process.exitCode=1;
});
