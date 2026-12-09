/* Original game + DOM/numeric state and real touch, never canvas pixels. */
const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright-core');
const base=process.env.GAME_URL||'http://localhost:8765/';
let browser,page,cdp;
async function battle(){await page.waitForFunction(()=>window.__offline?.started&&__offline.portrait.ready&&window.gg?.Game?._isInit&&gg.Game.Data.isInStart,null,{timeout:30000});await page.waitForTimeout(900);}
async function home(){await page.waitForFunction(()=>[...window.rd?.UI?._dialogDict?.values()||[]].some(n=>n.name==='homeUI'&&n.activeInHierarchy),null,{timeout:30000});await page.evaluate(()=>{for(const[k,n]of rd.UI._dialogDict)if(n.name==='luckShopUI')rd.UI.hideDialog(k);});await page.waitForTimeout(600);}
async function loaded(){await page.waitForFunction(()=>window.__offline?.started&&__offline.portrait.ready&&(window.gg?.Game?._isInit||__offline.menuUI?.isHome()),null,{timeout:30000});if(await page.evaluate(()=>gg.Game._inGame))await battle();else await home();}
async function settings(){await page.evaluate(()=>rd.UI.showDialog('homeActivity:prefab/setUI'));await page.click('#settings-toggle');}
async function closeSettings(){await page.click('#close-settings');await page.evaluate(()=>rd.UI.hideDialog('homeActivity:prefab/setUI'));await page.waitForFunction(()=>!__offline.cc.game.isPaused()&&!gg.Game.isStopGame);await page.waitForTimeout(350);}
async function rotate(wide){await page.setViewportSize(wide?{width:844,height:390}:{width:390,height:844});await page.waitForFunction(blocked=>__offline.portrait.blocked===blocked,wide);await page.waitForTimeout(150);}
async function touch(pos,type='touchStart'){await cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[pos]});}
async function unitCounts(){return page.evaluate(()=>[gg.Game.player,gg.Game.aiPlayer].map(c=>[...c.soldierMgr.allSoldier].filter(s=>s.uow===c&&!s.isDie&&s.node.activeInHierarchy).length));}
async function dragStart(fromKey,destination='trash'){
  const p=await page.evaluate(({fromKey,destination})=>{
    const bag=gg.Game.player.bagMgr,col=fromKey?bag.gridMap.get(fromKey).bindColumn:bag.pendingGrids[0].bindColumn;
    const camera=gg.Game._curGameNode.getChildByName('cameraRoot').getChildByName('Camera').getComponent(__offline.cc.Camera),canvas=document.getElementById('GameCanvas'),r=canvas.getBoundingClientRect();
    const project=node=>{const v=camera.worldToScreen(node.worldPosition);return{x:r.left+v.x/canvas.width*r.width,y:r.top+(1-v.y/canvas.height)*r.height};};
    const b=document.getElementById('battle-trash').getBoundingClientRect();
    return{from:project(col.node),to:fromKey?(destination==='trash'?{x:b.left+b.width/2,y:b.top+b.height/2}:project(bag.gridMap.get(destination).node)):project(bag.gridMap.get('3_0').node)};
  },{fromKey,destination});
  await touch(p.from);for(let i=1;i<=12;i++){await touch({x:p.from.x+(p.to.x-p.from.x)*i/12,y:p.from.y+(p.to.y-p.from.y)*i/12},'touchMove');await page.waitForTimeout(25);}
}
(async()=>{
  browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
  const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true});
  page=await context.newPage();cdp=await context.newCDPSession(page);const errors=[],missing=[];
  page.on('pageerror',e=>{errors.push(e.stack);console.error('RUNTIME',e.stack);});page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});page.on('response',r=>{if(r.status()>=400)missing.push([r.status(),r.url()]);});page.on('dialog',d=>d.accept());
  await page.goto(base);await battle();assert.equal(await page.locator('#portrait-guard').isVisible(),false);
  assert.equal((await(await page.request.get(base+'manifest.webmanifest')).json()).orientation,'portrait-primary');
  await page.evaluate(()=>{gg.Game.debugNoCreatePlayer=gg.Game.debugNoCreateAiPlayer=true;__offline.trash.saveEnabled(true);});
  const originalDpr=await page.evaluate(()=>devicePixelRatio);
  await rotate(true);assert.equal(await page.locator('#portrait-guard').isVisible(),true);assert.equal(await page.evaluate(()=>__offline.cc.game.isPaused()),true);
  const time=await page.evaluate(()=>gg.Game.Data.curRoundTime);await page.waitForTimeout(1100);assert.equal(await page.evaluate(()=>gg.Game.Data.curRoundTime),time);
  await page.evaluate(()=>__offline.cc.game.resume());assert.equal(await page.evaluate(()=>__offline.cc.game.isPaused()),true);
  await page.keyboard.press('Escape');await page.waitForTimeout(100);assert.equal(await page.locator('#portrait-guard').isVisible(),true);
  await page.evaluate(()=>document.getElementById('portrait-guard').close());await page.waitForTimeout(100);assert.equal(await page.locator('#portrait-guard').isVisible(),true);
  assert.equal(await page.locator('#battle-trash').isHidden(),true);
  await rotate(false);assert.equal(await page.locator('#portrait-guard').isVisible(),false);assert.equal(await page.evaluate(()=>__offline.cc.game.isPaused()),false);assert.equal(await page.evaluate(()=>devicePixelRatio),originalDpr);
  await page.evaluate(()=>__offline.cc.game.pause());await rotate(true);await rotate(false);assert.equal(await page.evaluate(()=>__offline.cc.game.isPaused()),true);await page.evaluate(()=>__offline.cc.game.resume());
  console.log('PASS real portrait/landscape gate, frozen battle clock, no Escape/close/resume bypass, retained external pause, restoration and unchanged DPR');
  await settings();await page.locator('#cheat-custom-grid').setChecked(true);
  await rotate(true);assert.equal(await page.locator('#portrait-guard').isVisible(),true);assert.equal(await page.evaluate(()=>document.getElementById('settings').open),true);
  await rotate(false);assert.equal(await page.locator('#settings').isVisible(),true);assert.equal(await page.locator('#cheat-custom-grid').isChecked(),true);assert.equal(await page.evaluate(()=>__offline.cc.game.isPaused()),true);await closeSettings();
  await page.evaluate(async()=>{__offline.trash.clearBattle('both');for(const c of [gg.Game.player,gg.Game.aiPlayer])await c.soldierMgr.debugAddSoldier(11,1,10);});
  const units=await unitCounts(),b=await page.locator('#battle-trash').boundingBox();await touch({x:b.x+b.width/2,y:b.y+b.height/2});await touch(null,'touchEnd');await rotate(true);await page.waitForTimeout(600);
  assert.deepEqual(await unitCounts(),units);await rotate(false);await page.waitForTimeout(400);assert.deepEqual(await unitCounts(),units);
  console.log('PASS existing settings draft/pause across rotation and cancellation of a pending trash deletion');
  await page.evaluate(()=>{gg.App.GuideMgr.getGuideBindShop=()=>null;gg.App.GuideMgr.getGuideText=()=>null;});await page.waitForFunction(()=>!gg.Game.player.bagMgr._isShopRefreshing);
  await page.evaluate(()=>gg.Game.player.bagMgr.refreshBagShop([[11,1],[11,1],[11,1],[11,1],[11,1]]));await page.waitForTimeout(1200);
  await dragStart();await touch(null,'touchEnd');await page.waitForTimeout(450);assert.equal(await page.evaluate(()=>gg.Game.player.bagMgr.gridMap.get('3_0').bindColumn?.data.value),11);
  await dragStart('3_0');assert.equal(await page.locator('#battle-trash').evaluate(n=>n.classList.contains('is-drop-target')),true);
  const cancels=await page.evaluate(()=>__platform.counts.TouchCancel||0);await rotate(true);await touch(null,'touchEnd');await rotate(false);await page.waitForTimeout(450);
  assert.equal(await page.evaluate(()=>gg.Game.player.bagMgr.gridMap.get('3_0').bindColumn?.data.value),11);assert((await page.evaluate(()=>__platform.counts.TouchCancel||0))>cancels);
  await dragStart('3_0','2_0');await rotate(true);await touch(null,'touchEnd');await rotate(false);await page.waitForTimeout(450);
  assert.equal(await page.evaluate(()=>gg.Game.player.bagMgr.gridMap.get('3_0').bindColumn?.data.value),11);
  assert.equal(await page.evaluate(()=>!!gg.Game.player.bagMgr.gridMap.get('2_0').bindColumn),false,'rotation must not commit a normal placement');
  console.log('PASS rotation cancels a real in-progress drag over trash without deleting or moving the card');
  await page.evaluate(()=>gg.Game.exitGame(0));await home();await settings();await page.click('#cache-offline');
  await page.waitForFunction(()=>__offline.cacheReady||!document.getElementById('cache-offline').disabled,null,{timeout:180000});assert.equal(await page.evaluate(()=>__offline.cacheReady),true);await closeSettings();
  await context.setOffline(true);await page.reload();await loaded();await rotate(true);assert.equal(await page.locator('#portrait-guard').isVisible(),true);assert.equal(await page.evaluate(()=>__offline.cc.game.isPaused()),true);await rotate(false);
  // A fresh load in landscape must be guarded even before original game data
  // has finished loading; portrait restoration then lets boot finish normally.
  await rotate(true);await page.reload();await page.waitForFunction(()=>window.__offline?.portrait?.ready,null,{timeout:30000});assert.equal(await page.locator('#portrait-guard').isVisible(),true);assert.equal(await page.evaluate(()=>__offline.cc.game.isPaused()),true);
  await rotate(false);await loaded();assert.equal(await page.evaluate(()=>__offline.trash.getEnabled()),true);assert.equal(await page.locator('#portrait-guard').isVisible(),false);
  assert.deepEqual(missing,[]);assert.deepEqual(errors,[]);console.log('PASS fully offline orientation enforcement, landscape boot, portrait boot recovery and retained saves with no runtime/HTTP errors');
  await browser.close();browser=null;
})().catch(async e=>{console.error(e);if(page)console.log('STATE',await page.evaluate(()=>({portrait:window.__offline?.portrait&&{blocked:__offline.portrait.blocked,ready:__offline.portrait.ready,status:__offline.portrait.lockStatus},paused:window.__offline?.cc?.game.isPaused(),game:window.gg?.Game?._isInit,guard:document.getElementById('portrait-guard').open})).catch(()=>null));await browser?.close();process.exitCode=1;});
