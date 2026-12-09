/* Original game + DOM/numeric state and real touch; no canvas pixels. */
const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright-core');
const base=process.env.GAME_URL||'http://localhost:8765/';
let browser,page,cdp;
async function battle(){await page.waitForFunction(()=>window.__offline?.started&&__offline.portrait.ready&&window.gg?.Game?._isInit&&gg.Game.Data.isInStart,null,{timeout:30000});await page.waitForTimeout(900);}
async function home(){await page.waitForFunction(()=>[...window.rd?.UI?._dialogDict?.values()||[]].some(n=>n.name==='homeUI'&&n.activeInHierarchy),null,{timeout:30000});await page.evaluate(()=>{for(const[k,n]of rd.UI._dialogDict)if(n.name==='luckShopUI')rd.UI.hideDialog(k);});await page.waitForTimeout(600);}
async function loaded(){await page.waitForFunction(()=>window.__offline?.started&&__offline.portrait.ready&&(window.gg?.Game?._isInit||__offline.menuUI?.isHome()),null,{timeout:30000});if(await page.evaluate(()=>gg.Game._inGame))await battle();else await home();}
async function settings(){await page.evaluate(()=>rd.UI.showDialog('homeActivity:prefab/setUI'));await page.click('#settings-toggle');}
async function closeSettings(){await page.click('#close-settings');await page.evaluate(()=>rd.UI.hideDialog('homeActivity:prefab/setUI'));await page.waitForFunction(()=>!__offline.cc.game.isPaused()&&!gg.Game.isStopGame);await page.waitForTimeout(350);}
async function rotate(wide,angle=wide?90:0){
  await page.setViewportSize(wide?{width:844,height:390}:{width:390,height:844});
  await page.evaluate(angle=>{Object.defineProperty(window,'orientation',{value:angle,configurable:true});Object.defineProperties(screen.orientation,{angle:{value:angle,configurable:true},type:{value:angle===90?'landscape-primary':angle===270?'landscape-secondary':angle===180?'portrait-secondary':'portrait-primary',configurable:true}});__offline.portrait.refresh();},angle);
  await page.waitForTimeout(250);
  assert.deepEqual(await page.evaluate(()=>{const f=__offline.portrait.getFrame();return[f.width,f.height,f.angle]}),[390,844,-angle||0]);
}
async function touch(pos,type='touchStart'){await cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[pos]});}
async function tapTrash(){const b=await page.locator('#battle-trash').boundingBox();assert(b);await touch({x:b.x+b.width/2,y:b.y+b.height/2});await touch(null,'touchEnd');}
async function unitCounts(){return page.evaluate(()=>[gg.Game.player,gg.Game.aiPlayer].map(c=>[...c.soldierMgr.allSoldier].filter(s=>s.uow===c&&!s.isDie&&s.node.activeInHierarchy).length));}
async function fillUnits(){await page.evaluate(async()=>{__offline.trash.clearBattle('both');for(const c of [gg.Game.player,gg.Game.aiPlayer])for(const id of [11,301])await c.soldierMgr.debugAddSoldier(id,1,10);});assert.deepEqual(await unitCounts(),[2,2]);}
async function dragStart(fromKey,destination='trash'){
  const p=await page.evaluate(({fromKey,destination})=>{
    const bag=gg.Game.player.bagMgr,col=fromKey?bag.gridMap.get(fromKey).bindColumn:bag.pendingGrids[0].bindColumn;
    const camera=gg.Game._curGameNode.getChildByName('cameraRoot').getChildByName('Camera').getComponent(__offline.cc.Camera),canvas=document.getElementById('GameCanvas');
    const project=node=>__offline.portrait.toClient(__offline.portrait.project(node.worldPosition,camera,canvas));
    const b=document.getElementById('battle-trash').getBoundingClientRect();
    return{from:project(col.node),to:fromKey?(destination==='trash'?{x:b.left+b.width/2,y:b.top+b.height/2}:project(bag.gridMap.get(destination).node)):project(bag.gridMap.get('3_0').node)};
  },{fromKey,destination});
  await touch(p.from);for(let i=1;i<=12;i++){await touch({x:p.from.x+(p.to.x-p.from.x)*i/12,y:p.from.y+(p.to.y-p.from.y)*i/12},'touchMove');await page.waitForTimeout(25);}
}
async function setShop(){await page.waitForFunction(()=>!gg.Game.player.bagMgr._isShopRefreshing);await page.evaluate(()=>gg.Game.player.bagMgr.refreshBagShop([[11,1],[11,1],[11,1],[11,1],[11,1]]));await page.waitForTimeout(1200);}
(async()=>{
  browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
  const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true});
  page=await context.newPage();cdp=await context.newCDPSession(page);const errors=[],missing=[];
  page.on('pageerror',e=>{errors.push(e.stack);console.error('RUNTIME',e.stack);});page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});page.on('response',r=>{if(r.status()>=400)missing.push([r.status(),r.url()]);});page.on('dialog',d=>d.accept());
  await page.goto(base);await battle();assert.equal(await page.locator('#portrait-guard').count(),0);
  assert.equal((await(await page.request.get(base+'manifest.webmanifest')).json()).orientation,'portrait-primary');
  await page.evaluate(()=>{gg.Game.debugNoCreatePlayer=gg.Game.debugNoCreateAiPlayer=true;gg.Game.playerInjuryFreeDebug=gg.Game.aiInjuryFreeDebug=true;__offline.trash.saveEnabled(true);});
  const original=await page.evaluate(()=>[canvas.width,canvas.height,devicePixelRatio,cc.view.getVisibleSize().width,cc.view.getVisibleSize().height]);
  await rotate(true);assert.equal(await page.evaluate(()=>__offline.cc.game.isPaused()),false);assert.equal(await page.locator('#battle-trash').isVisible(),true);
  assert.deepEqual(await page.evaluate(()=>[canvas.width,canvas.height,devicePixelRatio,cc.view.getVisibleSize().width,cc.view.getVisibleSize().height]),original);
  const time=await page.evaluate(()=>gg.Game.Data.curRoundTime);await page.waitForTimeout(1100);assert.notEqual(await page.evaluate(()=>gg.Game.Data.curRoundTime),time,'landscape must not freeze battle');
  await rotate(true,270);await rotate(false,180);assert.equal(await page.evaluate(()=>__offline.cc.game.isPaused()),false);await rotate(false);
  await page.evaluate(()=>__offline.cc.game.pause());await rotate(true);await rotate(false);assert.equal(await page.evaluate(()=>__offline.cc.game.isPaused()),true);await page.evaluate(()=>__offline.cc.game.resume());
  console.log('PASS fixed engine frame/backing size/DPR, 90/270/180 display compensation, continuing battle clock, no prompt and unchanged external pause');
  await settings();await page.locator('#cheat-custom-grid').setChecked(true);await rotate(true);
  assert.equal(await page.locator('#settings').isVisible(),true);assert.equal(await page.evaluate(()=>document.getElementById('settings').open),true);
  assert.deepEqual(await page.evaluate(()=>{const m=new DOMMatrix(getComputedStyle(document.getElementById('settings')).transform);return[m.a,m.b,m.c,m.d]}),await page.evaluate(()=>{const m=new DOMMatrix(getComputedStyle(document.getElementById('PortraitRoot')).transform);return[m.a,m.b,m.c,m.d]}));
  assert.equal(await page.locator('#cheat-custom-grid').isChecked(),true);await page.locator('#cheat-custom-grid').setChecked(false);assert.equal(await page.locator('#cheat-custom-grid').isChecked(),false);
  assert.equal(await page.evaluate(()=>__offline.cc.game.isPaused()),true);await closeSettings();
  await fillUnits();await tapTrash();await page.waitForTimeout(430);assert.deepEqual(await unitCounts(),[0,2]);
  await fillUnits();await tapTrash();await page.waitForTimeout(70);await tapTrash();await page.waitForTimeout(430);assert.deepEqual(await unitCounts(),[2,0]);
  await fillUnits();const b=await page.locator('#battle-trash').boundingBox();await touch({x:b.x+b.width/2,y:b.y+b.height/2});await page.waitForTimeout(730);assert.deepEqual(await unitCounts(),[0,0]);await touch(null,'touchEnd');
  await fillUnits();await tapTrash();await rotate(false);await page.waitForTimeout(500);assert.deepEqual(await unitCounts(),[2,2]);
  console.log('PASS rotated top-layer settings/draft and real checkbox/close touch, rotated trash single/double/hold, canceled pending deletion');
  await page.evaluate(()=>{gg.App.GuideMgr.getGuideBindShop=()=>null;gg.App.GuideMgr.getGuideText=()=>null;});
  await rotate(true);await setShop();await dragStart();await touch(null,'touchEnd');await page.waitForTimeout(450);assert.equal(await page.evaluate(()=>gg.Game.player.bagMgr.gridMap.get('3_0').bindColumn?.data.value),11);
  await dragStart('3_0');assert.equal(await page.locator('#battle-trash').evaluate(n=>n.classList.contains('is-drop-target')),true);await touch(null,'touchEnd');await page.waitForTimeout(450);assert.equal(await page.evaluate(()=>!!gg.Game.player.bagMgr.gridMap.get('3_0').bindColumn),false);
  await rotate(true,270);await setShop();await dragStart();await touch(null,'touchEnd');await page.waitForTimeout(450);assert.equal(await page.evaluate(()=>gg.Game.player.bagMgr.gridMap.get('3_0').bindColumn?.data.value),11);
  await dragStart('3_0');const cancels=await page.evaluate(()=>__platform.counts.TouchCancel||0);await rotate(false);await touch(null,'touchEnd');await page.waitForTimeout(450);
  assert.equal(await page.evaluate(()=>gg.Game.player.bagMgr.gridMap.get('3_0').bindColumn?.data.value),11);assert((await page.evaluate(()=>__platform.counts.TouchCancel||0))>cancels);
  await dragStart('3_0','2_0');await rotate(true);await touch(null,'touchEnd');await rotate(false);await page.waitForTimeout(450);
  assert.equal(await page.evaluate(()=>gg.Game.player.bagMgr.gridMap.get('3_0').bindColumn?.data.value),11);assert.equal(await page.evaluate(()=>!!gg.Game.player.bagMgr.gridMap.get('2_0').bindColumn),false);
  console.log('PASS real rotated recruitment-card placement, drag-to-trash, opposite-side coordinates and no rotation-time deletion/placement');
  await page.evaluate(()=>gg.Game.exitGame(0));await home();await rotate(true);await page.click('#skills-toggle');assert.equal(await page.locator('#skills-dialog').isVisible(),true);await page.click('#close-skills');await page.click('#rank-toggle');assert.equal(await page.locator('#rank-dialog').isVisible(),true);await page.click('#close-rank');
  await settings();await page.click('#cache-offline');await page.waitForFunction(()=>__offline.cacheReady||!document.getElementById('cache-offline').disabled,null,{timeout:180000});assert.equal(await page.evaluate(()=>__offline.cacheReady),true);await closeSettings();
  await context.setOffline(true);await page.reload();await loaded();
  assert.deepEqual(await page.evaluate(()=>{const f=__offline.portrait.getFrame();return[f.width,f.height]}),[390,844]);assert.equal(await page.locator('#portrait-guard').count(),0);assert.equal(await page.evaluate(()=>__offline.trash.getEnabled()),true);assert.equal(await page.evaluate(()=>cc.game.isPaused()),false);
  await rotate(false);await page.reload();await loaded();assert.equal(await page.evaluate(()=>__offline.trash.getEnabled()),true);
  assert.deepEqual(missing,[]);assert.deepEqual(errors,[]);console.log('PASS rotated homepage/native settings/skill/rank entries, fully offline landscape and portrait boot, retained saves and no runtime/HTTP errors');
  await browser.close();browser=null;
})().catch(async e=>{console.error(e);if(page)console.log('STATE',await page.evaluate(()=>({portrait:window.__offline?.portrait&&{frame:__offline.portrait.getFrame(),ready:__offline.portrait.ready,status:__offline.portrait.lockStatus},canvas:window.canvas&&[canvas.width,canvas.height,canvas.getBoundingClientRect().toJSON()],paused:window.__offline?.cc?.game.isPaused(),game:window.gg?.Game?._isInit})).catch(()=>null));await browser?.close();process.exitCode=1;});
