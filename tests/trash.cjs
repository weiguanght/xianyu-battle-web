/* Original game, numeric state and real pointer/touch input only. No media or
 * screenshots. Run against a locally built web/; no deployment is performed. */
const assert = require('node:assert/strict'), fs = require('node:fs/promises');
const {chromium} = require(process.env.PLAYWRIGHT_PATH || 'playwright-core');
const base = process.env.GAME_URL || 'http://localhost:8765/';
let browser,page,cdp;
async function battle() {
  await page.waitForFunction(()=>window.__offline?.started && window.gg?.Game?._isInit && gg.Game.Data.isInStart
    && gg.Game.player.bagMgr.pendingGrids.every(g=>g.bindColumn?.node.activeInHierarchy),null,{timeout:30000});
  await page.waitForTimeout(1200);
}
async function home() {
  await page.waitForFunction(()=>[...window.rd?.UI?._dialogDict?.values()||[]].some(n=>n.name==='homeUI'&&n.activeInHierarchy),null,{timeout:30000});
  await page.evaluate(()=>{for(const [key,n] of rd.UI._dialogDict)if(n.name==='luckShopUI')rd.UI.hideDialog(key);});
  await page.waitForTimeout(600);
}
async function loaded() {
  await page.waitForFunction(()=>window.__offline?.started && (window.gg?.Game?._isInit || window.__offline?.menuUI?.isHome()),null,{timeout:30000});
  if(await page.evaluate(()=>!!gg.Game._inGame)) {await battle();await exit();} else await home();
}
async function exit() {await page.evaluate(()=>gg.Game.exitGame(0));await home();}
async function start() {
  await page.evaluate(()=>{
    const walk=n=>n.activeInHierarchy&&(n.getComponent('HomeUI')||n.children.map(walk).find(Boolean));
    walk(cc.director.getScene())._onStartBtn();
  });await battle();
}
async function openSettings() {await page.evaluate(()=>rd.UI.showDialog('homeActivity:prefab/setUI'));await page.click('#settings-toggle');}
async function closeSettings() {
  await page.click('#close-settings');await page.evaluate(()=>rd.UI.hideDialog('homeActivity:prefab/setUI'));
  await page.waitForFunction(()=>!__offline.cc.game.isPaused()&&!gg.Game.isStopGame);await page.waitForTimeout(400);
}
const enabled=()=>page.evaluate(()=>__offline.trash.getEnabled());
const hidden=()=>page.locator('#battle-trash').isHidden();
async function numbers() {
  return page.evaluate(()=>{
    const count=c=>[...c.soldierMgr.allSoldier].filter(s=>s.uow===c&&s.node.activeInHierarchy&&!s.isDie).length;
    return {counts:[count(gg.Game.player),count(gg.Game.aiPlayer)],hp:[gg.Game.player.curHP,gg.Game.aiPlayer.curHP],
      rewards:gg.Game.Data.weaponPieceRewardIds.slice(),grids:[gg.Game.player.bagMgr.allBattleColumn.size,gg.Game.aiPlayer.bagMgr.allBattleColumn.size]};
  });
}
async function fillUnits() {
  await page.evaluate(async()=>{
    const game=gg.Game;game.debugNoCreatePlayer=game.debugNoCreateAiPlayer=true;
    game.playerInjuryFreeDebug=game.aiInjuryFreeDebug=true;
    __offline.trash.clearBattle('both');
    for(const camp of [game.player,game.aiPlayer])for(const id of [11,301])await camp.soldierMgr.debugAddSoldier(id,1,10);
    window.__trashUnits=[...game.player.soldierMgr.allSoldier,...game.aiPlayer.soldierMgr.allSoldier];
  });
  assert.deepEqual((await numbers()).counts,[2,2]);
}
async function center() {const r=await page.locator('#battle-trash').boundingBox();assert(r);return{x:r.x+r.width/2,y:r.y+r.height/2};}
async function touchStart(pos) {await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[pos]});}
async function touchEnd() {await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}
async function tap() {await touchStart(await center());await touchEnd();}
async function drag(index,destination,fromKey,cancel=false,disable=false) {
  const pos=await page.evaluate(({index,destination,fromKey})=>{
    const bag=gg.Game.player.bagMgr,column=fromKey?bag.gridMap.get(fromKey).bindColumn:bag.pendingGrids[index].bindColumn;
    const camera=gg.Game._curGameNode.getChildByName('cameraRoot').getChildByName('Camera').getComponent(__offline.cc.Camera);
    const canvas=document.getElementById('GameCanvas'),rect=canvas.getBoundingClientRect();
    const project=node=>{const p=camera.worldToScreen(node.worldPosition);return{x:rect.left+p.x/canvas.width*rect.width,y:rect.top+(1-p.y/canvas.height)*rect.height};};
    const r=document.getElementById('battle-trash').getBoundingClientRect();
    window.__trashCard=column;window.__trashGrid=column.bindGrid;window.__trashLink=column.data.linkColumn;
    return{from:project(column.node),to:destination==='trash'?{x:r.left+r.width/2,y:r.top+r.height/2}:project(bag.gridMap.get(destination).node),id:column.data.value};
  },{index,destination,fromKey});
  await touchStart(pos.from);
  for(let i=1;i<=14;i++) {
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:pos.from.x+(pos.to.x-pos.from.x)*i/14,y:pos.from.y+(pos.to.y-pos.from.y)*i/14}]});
    await page.waitForTimeout(25);
  }
  if(destination==='trash'&&fromKey&&!cancel&&!disable)assert.equal(await page.locator('#battle-trash').evaluate(n=>n.classList.contains('is-drop-target')),true);
  if(disable)await page.evaluate(()=>__offline.trash.saveEnabled(false));
  if(cancel)await cdp.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});else await touchEnd();
  await page.waitForTimeout(450);return pos.id;
}
async function refresh(rows) {
  await page.waitForFunction(()=>!gg.Game.player.bagMgr._isShopRefreshing);
  await page.evaluate(rows=>gg.Game.player.bagMgr.refreshBagShop(rows),rows);await page.waitForTimeout(1200);
  assert.deepEqual(await page.evaluate(()=>gg.Game.player.bagMgr._shopData),rows,'deterministic recruitment rows');
}
(async()=>{
  browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
  const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true});
  page=await context.newPage();cdp=await context.newCDPSession(page);
  const errors=[],missing=[],remote=[];
  page.on('pageerror',e=>{errors.push(e.stack);console.error('RUNTIME',e.stack);});
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  page.on('response',r=>{if(r.status()>=400)missing.push([r.status(),r.url()]);});
  page.on('request',r=>{if(/^https?:/.test(r.url())&&new URL(r.url()).origin!==new URL(base).origin)remote.push(r.url());});
  page.on('dialog',d=>d.accept());
  await page.goto(base);await battle();assert.equal(await enabled(),false);assert.equal(await hidden(),true);
  await exit();assert.equal(await hidden(),true);await openSettings();
  assert.equal(await page.locator('#delete-button-enabled').isChecked(),false);
  await page.locator('#delete-button-enabled').setChecked(true);assert.equal(await enabled(),true);
  await closeSettings();assert.equal(await hidden(),true,'home never shows battle trash');
  await page.evaluate(()=>__offline.cheats.saveSettings({customGrid:true,gridCount:28,heroesOnly:false,recruitMode:'hero',customLevel:false,recruitLevel:1}));
  await start();await page.locator('#battle-trash').waitFor({state:'visible'});
  await fillUnits();let before=await numbers();await tap();await page.waitForTimeout(100);assert.deepEqual((await numbers()).counts,[2,2]);
  await page.waitForTimeout(260);let after=await numbers();assert.deepEqual(after.counts,[0,2]);assert.deepEqual(after.hp,before.hp);assert.deepEqual(after.rewards,before.rewards);assert.deepEqual(after.grids,before.grids);
  assert.equal(await page.evaluate(()=>__trashUnits.filter(s=>s.uow.isPlayer).every(s=>!s.node.activeInHierarchy&&s.isDie&&!s.uow.soldierMgr.allSoldier.has(s))),true);
  await fillUnits();before=await numbers();await tap();await page.waitForTimeout(90);await tap();await page.waitForTimeout(400);
  assert.deepEqual((await numbers()).counts,[2,0]);assert.deepEqual((await numbers()).hp,before.hp);
  await fillUnits();const at=await center();await page.mouse.dblclick(at.x,at.y,{delay:90});await page.waitForTimeout(400);assert.deepEqual((await numbers()).counts,[2,0]);
  await fillUnits();await touchStart(await center());await page.waitForTimeout(720);assert.deepEqual((await numbers()).counts,[0,0]);
  await page.evaluate(async()=>{for(const c of [gg.Game.player,gg.Game.aiPlayer])await c.soldierMgr.debugAddSoldier(11,1,10);});
  await touchEnd();await page.waitForTimeout(400);assert.deepEqual((await numbers()).counts,[1,1],'long press has no trailing single or double');
  console.log('PASS real touch single/double/hold and mouse double, live unit cleanup, no trailing deletion, unchanged camp HP, drops and grid cards');
  await fillUnits();await touchStart(await center());await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:15,y:200}]});
  await page.waitForTimeout(700);await touchEnd();assert.deepEqual((await numbers()).counts,[2,2]);
  await touchStart(await center());await cdp.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});await page.waitForTimeout(700);assert.deepEqual((await numbers()).counts,[2,2]);
  await tap();await page.evaluate(()=>__offline.trash.saveEnabled(false));await page.waitForTimeout(400);assert.deepEqual((await numbers()).counts,[2,2]);assert.equal(await hidden(),true);
  await page.evaluate(()=>__offline.trash.saveEnabled(true));await openSettings();assert.equal(await hidden(),true);await closeSettings();assert.equal(await hidden(),false);
  console.log('PASS touch move/cancel and switch-off cancel pending deletion; native/DOM settings and pause hide the button');
  await page.evaluate(()=>{
    __offline.trash.clearBattle('both');const mgr=gg.Game.player.soldierMgr,original=mgr._getSoldierNodes;
    window.__oldSoldierNodes=original;
    mgr._getSoldierNodes=function(...args){return original.apply(this,args).then(nodes=>new Promise(resolve=>{window.__releaseSpawn=()=>resolve(nodes);}));};
    window.__pendingSpawn=mgr.debugAddSoldier(11,1,10);
  });
  await page.waitForFunction(()=>typeof window.__releaseSpawn==='function');await tap();await page.waitForTimeout(370);
  await page.evaluate(async()=>{__releaseSpawn();await __pendingSpawn;gg.Game.player.soldierMgr._getSoldierNodes=__oldSoldierNodes;delete window.__releaseSpawn;});
  assert.deepEqual((await numbers()).counts,[0,0]);
  await page.evaluate(async()=>gg.Game.player.soldierMgr.debugAddSoldier(11,1,10));assert.deepEqual((await numbers()).counts,[1,0]);
  console.log('PASS clear cancels previously pending async spawn, while future normal/debug spawns still work');
  // The fresh-save tutorial supplies its own first few card batches. Disable
  // only that scripted fixture override while testing explicit original rows.
  await page.evaluate(()=>{gg.App.GuideMgr.getGuideBindShop=()=>null;gg.App.GuideMgr.getGuideText=()=>null;});
  await refresh([[11,1],[201,1],[202,1],[301,1],[11,1]]);
  await drag(0,'trash');assert.equal(await page.evaluate(()=>gg.Game.player.bagMgr.pendingGrids[0].bindColumn?.data.value),11,'shop cards cannot be deleted');
  await drag(0,'2_0');assert.equal(await page.evaluate(()=>gg.Game.player.bagMgr.gridMap.get('2_0').bindColumn?.data.value),11);
  const resourcesBefore=await page.evaluate(()=>{gg.Game.player.bagMgr._secondCD=-3;return gg.Game.player.service.getCount(gg.Game.player.bagMgr.buyConsume.valueType);});
  await drag(0,'trash','2_0');
  assert.equal(await page.evaluate(()=>!!gg.Game.player.bagMgr.gridMap.get('2_0').bindColumn),false);
  assert.equal(await page.evaluate(()=>!__trashCard.node.activeInHierarchy&&!gg.Game.player.bagMgr.allBattleColumn.has(__trashCard)),true);
  assert.equal(await page.evaluate(()=>gg.Game.player.service.getCount(gg.Game.player.bagMgr.buyConsume.valueType)),resourcesBefore);
  await drag(1,'2_0');await drag(2,'3_0');
  await page.waitForFunction(()=>gg.Game.player.bagMgr.gridMap.get('2_0').bindColumn?.data.linkColumn?.data.value===301);
  await drag(0,'trash','2_0');
  assert.equal(await page.evaluate(()=>!!gg.Game.player.bagMgr.gridMap.get('2_0').bindColumn),false);
  assert.deepEqual(await page.evaluate(()=>{
    const other=gg.Game.player.bagMgr.gridMap.get('3_0').bindColumn;
    return{id:other.data.value,linked:!!other.data.linkColumn,visible:other._root.active,oldHeroActive:__trashLink.node.activeInHierarchy};
  }),{id:202,linked:false,visible:true,oldHeroActive:false});
  await drag(3,'4_0');assert.equal(await page.evaluate(()=>gg.Game.player.bagMgr.gridMap.get('4_0').bindColumn?.data.value),301);
  await drag(0,'trash','4_0');assert.equal(await page.evaluate(()=>!!gg.Game.player.bagMgr.gridMap.get('4_0').bindColumn),false);
  await drag(4,'2_0');await drag(0,'trash','2_0',true);assert.equal(await page.evaluate(()=>gg.Game.player.bagMgr.gridMap.get('2_0').bindColumn?.data.value),11);
  await drag(0,'trash','2_0',false,true);assert.equal(await page.evaluate(()=>gg.Game.player.bagMgr.gridMap.get('2_0').bindColumn?.data.value),11);
  await page.evaluate(()=>__offline.trash.saveEnabled(true));await drag(0,'3_1','2_0');assert.equal(await page.evaluate(()=>gg.Game.player.bagMgr.gridMap.get('3_1').bindColumn?.data.value),11);
  // Mouse drag uses the same original input path; DOM target must not steal up.
  const source=await page.evaluate(()=>{
    const n=gg.Game.player.bagMgr.gridMap.get('3_1').bindColumn.node,c=gg.Game._curGameNode.getChildByName('cameraRoot').getChildByName('Camera').getComponent(__offline.cc.Camera),p=c.worldToScreen(n.worldPosition),r=document.getElementById('GameCanvas').getBoundingClientRect();
    return{x:r.left+p.x/document.getElementById('GameCanvas').width*r.width,y:r.top+(1-p.y/document.getElementById('GameCanvas').height)*r.height};
  });
  await page.mouse.move(source.x,source.y);await page.mouse.down();const drop=await center();await page.mouse.move(drop.x,drop.y,{steps:16});await page.mouse.up();await page.waitForTimeout(450);
  assert.equal(await page.evaluate(()=>!!gg.Game.player.bagMgr.gridMap.get('3_1').bindColumn),false);
  console.log('PASS real touch/mouse deployed-card removal, shop isolation, composed-hero unlink with surviving other letter, full hero removal, no refunds, canceled/disabled drops and normal moves');
  for(const size of [{width:320,height:568},{width:1280,height:900},{width:390,height:844}]) {
    await page.setViewportSize(size);await page.waitForTimeout(350);
    const layout=await page.evaluate(()=>{
      const cc=__offline.cc,b=gg.Game.player.bagMgr._buyBtn,cam=gg.Game._curGameNode.getChildByName('cameraRoot').getChildByName('Camera').getComponent(cc.Camera);
      const box=b.getComponent(cc.UITransform).getBoundingBoxToWorld(),canvas=document.getElementById('GameCanvas'),r=canvas.getBoundingClientRect();
      const p=cam.worldToScreen(new cc.Vec3(box.x+box.width/2,box.y,0)),t=document.getElementById('battle-trash').getBoundingClientRect();
      return{buy:{x:r.left+p.x/canvas.width*r.width,bottom:r.top+(1-p.y/canvas.height)*r.height},trash:t.toJSON(),hidden:document.getElementById('battle-trash').hidden};
    });
    assert.equal(layout.hidden,false);assert(Math.abs(layout.trash.x+layout.trash.width/2-layout.buy.x)<2);
    assert(layout.trash.top>=layout.buy.bottom-1,JSON.stringify({size,layout}));assert(layout.trash.bottom<=size.height);
  }
  console.log('PASS portrait mobile, small mobile and desktop resize positioning under original recruit button');
  await exit();assert.equal(await hidden(),true);await page.reload();await loaded();assert.equal(await enabled(),true);assert.equal(await hidden(),true);
  await openSettings();const downloaded=page.waitForEvent('download');await page.click('#export-save');const buffer=await fs.readFile(await(await downloaded).path());
  assert.equal(JSON.parse(buffer).game,'xianyu-offline');await closeSettings();await page.evaluate(()=>__offline.trash.saveEnabled(false));
  await page.reload();await loaded();assert.equal(await enabled(),false);await openSettings();
  const imported=page.waitForEvent('load');await page.locator('#import-save').setInputFiles({name:'trash-save.json',mimeType:'application/json',buffer});await imported;await loaded();assert.equal(await enabled(),true);
  await openSettings();await page.click('#cache-offline');
  await page.waitForFunction(()=>__offline.cacheReady||!document.getElementById('cache-offline').disabled,null,{timeout:180000});
  assert.equal(await page.evaluate(()=>__offline.cacheReady),true);await closeSettings();
  await context.setOffline(true);await page.reload();await loaded();assert.equal(await enabled(),true);
  await start();assert.equal(await hidden(),false);await fillUnits();await tap();await page.waitForTimeout(370);assert.deepEqual((await numbers()).counts,[0,2]);
  await exit();await context.setOffline(false);
  console.log('PASS complete resource cache and real touch deletion after fully offline restart');
  await start();assert.equal(await hidden(),false);await page.evaluate(()=>gg.Game.gameOver(true));assert.equal(await hidden(),true);
  // Let the ORIGINAL delayed result UI and failure animation finish loading
  // before teardown; exiting immediately races the game's unloaded bundles.
  await page.waitForFunction(()=>[...rd.UI._dialogDict.values()].some(n=>n.name==='gameResultUI'&&n.activeInHierarchy),null,{timeout:15000});
  await page.waitForTimeout(1000);
  await exit();await openSettings();const reset=page.waitForEvent('load');await page.click('#reset-save');await reset;await battle();assert.equal(await enabled(),false);assert.equal(await hidden(),true);
  assert.deepEqual(missing,[]);assert.deepEqual(errors,[]);assert.deepEqual(remote,[]);
  console.log('PASS refresh/export/import and reset persistence, homepage/result/default-off visibility, and no runtime/HTTP/external-request errors');
  await browser.close();browser=null;
})().catch(async error=>{
  console.error(error);if(page)console.log('FAILURE STATE',await page.evaluate(()=>({enabled:window.__offline?.trash?.ready&&__offline.trash.getEnabled(),
    paused:window.__offline?.cc?.game.isPaused(),stopped:window.gg?.Game?.isStopGame,inGame:window.gg?.Game?._inGame,
    status:document.getElementById('battle-trash-status').textContent,hidden:document.getElementById('battle-trash').hidden,
    dialogs:[...window.rd?.UI?._dialogDict?.values()||[]].filter(n=>n.activeInHierarchy).map(n=>n.name)})).catch(()=>null));
  await browser?.close();process.exitCode=1;
});
