/* Real menu buttons and CSS coordinates only. No screenshots/media reads. */
const assert = require('node:assert/strict');
const {chromium} = require(process.env.PLAYWRIGHT_PATH || 'playwright-core');
const base=process.env.GAME_URL || 'http://localhost:8765/';
let browser, observedPage;
async function component(page,name) {
  await page.waitForFunction(name => {
    const find=node => node.activeInHierarchy && (node.getComponent(name) || node.children.map(find).find(Boolean));
    return !!window.cc?.director?.getScene() && !!find(cc.director.getScene());
  },name,{timeout:30000});
}
async function target(page,kind) {
  return page.evaluate(kind => {
    const cc=__offline.cc;
    const find=(node,name) => node.activeInHierarchy && (node.getComponent(name) || node.children.map(child=>find(child,name)).find(Boolean));
    const ui=find(cc.director.getScene(),kind==='home'?'HomeUI':'SetUI');
    const node=kind==='home'?rd.Utils.getNodeByName(ui._subPrefab,'setBtn'):ui.centerUI.getChildByName('closeBtn');
    const cam=cc.find('Canvas/Camera').getComponent(cc.Camera);
    const canvas=document.getElementById('GameCanvas'),rect=canvas.getBoundingClientRect();
    const box=node.getComponent(cc.UITransform).getBoundingBoxToWorld();
    // Use the visual center rather than assuming the prefab anchor is centered.
    const pixel=cam.worldToScreen(new cc.Vec3(box.x+box.width/2,box.y+box.height/2,0));
    const bottom=cam.worldToScreen(new cc.Vec3(box.x+box.width,box.y,0));
    return {x:rect.left+pixel.x/canvas.width*rect.width,y:rect.top+(1-pixel.y/canvas.height)*rect.height,
      bottom:rect.top+(1-bottom.y/canvas.height)*rect.height};
  },kind);
}
async function click(page,position,touch) {
  if (touch) await page.touchscreen.tap(position.x,position.y);
  else await page.mouse.click(position.x,position.y);
}
async function layout(page) {
  const anchor=await target(page,'home'),box=await page.locator('#skills-toggle').boundingBox();
  assert(box);assert(Math.abs(box.y-anchor.bottom-6)<2,'skill button must be directly below original settings icon');
  assert(Math.abs(box.x+box.width/2-anchor.x)<5,'skill button must align with original settings icon');
  assert(box.x>=0 && box.x+box.width<=await page.evaluate(()=>innerWidth));
  const rank=await page.locator('#rank-toggle').boundingBox();assert(rank);
  assert(Math.abs(rank.y-box.y-box.height-6)<2,'rank entry follows skill entry');
  assert(rank.y+rank.height<=await page.evaluate(()=>innerHeight),'rank entry remains in viewport');
  assert(Math.abs(rank.x-box.x)<2);
}
(async()=>{
  browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
  for (const options of [
    {viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true},
    {viewport:{width:1280,height:900},deviceScaleFactor:1,hasTouch:false},
    {viewport:{width:320,height:568},deviceScaleFactor:3,isMobile:true,hasTouch:true}
  ]) {
    const context=await browser.newContext(options),page=await context.newPage(),errors=[];
    observedPage=page;
    page.on('pageerror',e=>errors.push(e.stack));
    await page.goto(base);
    await page.waitForFunction(()=>window.__offline?.started&&window.gg?.Game?._isInit,null,{timeout:30000});
    assert.equal(await page.locator('#settings-toggle').isVisible(),false);
    assert.equal(await page.locator('#skills-toggle').isVisible(),false);
    assert.equal(await page.locator('#rank-toggle').isVisible(),false);
    await page.evaluate(()=>gg.Game.exitGame(0));await component(page,'HomeUI');
    await page.locator('#skills-toggle').waitFor({state:'visible'});await layout(page);
    assert.equal(await page.locator('#quick-controls #skills-toggle').count(),0);
    assert.equal(await page.locator('#quick-controls #settings-toggle').count(),0);
    await click(page,await target(page,'home'),options.hasTouch);await component(page,'SetUI');
    await page.locator('#settings-toggle').waitFor({state:'visible'});
    assert.equal(await page.locator('#skills-toggle').isVisible(),false);
    const offline=await page.locator('#settings-toggle').boundingBox();assert(offline.width>=70 && offline.height>=44);
    await page.click('#settings-toggle');assert.equal(await page.locator('#settings').isVisible(),true);
    assert.equal(await page.locator('#settings-toggle').isVisible(),false);
    await page.click('#close-settings');await page.locator('#settings-toggle').waitFor({state:'visible'});
    assert.equal(await page.locator('#skills-toggle').isVisible(),false,'return to settings, not directly to home');
    await page.waitForFunction(()=>!cc.game.isPaused() && !rd.UI.getDialogByName('homeActivity:prefab/setUI').getComponent('SetUI').isUIAnimPlaying);
    const closeTarget=await target(page,'settings'),viewport=page.viewportSize();
    // The shipped mobile prefab's close icon can be above the viewport in a
    // wide desktop window. Its original background-click close still works.
    await click(page,closeTarget.y<0 || closeTarget.y>viewport.height
      ? {x:4,y:viewport.height-4} : closeTarget,options.hasTouch);
    await page.locator('#skills-toggle').waitFor({state:'visible'});
    assert.equal(await page.locator('#settings-toggle').isVisible(),false);
    await page.click('#skills-toggle');assert.equal(await page.locator('#skills-dialog').isVisible(),true);
    await page.click('#close-skills');await page.locator('#skills-toggle').waitFor({state:'visible'});
    await page.click('#rank-toggle');assert.equal(await page.locator('#rank-dialog').isVisible(),true);
    assert.equal(await page.locator('#skills-toggle').isVisible(),false);
    await page.click('#close-rank');await page.locator('#rank-toggle').waitFor({state:'visible'});
    await page.evaluate(()=>rd.UI.showDialog('homeActivity:prefab/avatarSelectUI'));await component(page,'AvatarSelectUI');
    assert.equal(await page.locator('#skills-toggle').isVisible(),false,'other homepage popups cannot be covered by the skill button');
    assert.equal(await page.locator('#rank-toggle').isVisible(),false);
    await page.evaluate(()=>rd.UI.hideDialog('homeActivity:prefab/avatarSelectUI'));
    await page.locator('#skills-toggle').waitFor({state:'visible'});
    await page.setViewportSize({width:options.viewport.width+38,height:options.viewport.height+72});
    await page.waitForTimeout(500);await layout(page);
    // Closing nested offline settings must not unpause an already-paused game.
    await click(page,await target(page,'home'),options.hasTouch);
    await page.locator('#settings-toggle').waitFor({state:'visible'});
    await page.evaluate(()=>cc.game.pause());await page.click('#settings-toggle');await page.click('#close-settings');
    await page.waitForTimeout(100);assert.equal(await page.evaluate(()=>cc.game.isPaused()),true);
    await page.evaluate(()=>{cc.game.resume();rd.UI.hideDialog('homeActivity:prefab/setUI');});
    await page.locator('#skills-toggle').waitFor({state:'visible'});
    await page.evaluate(()=>{
      const find=node=>node.activeInHierarchy&&(node.getComponent('HomeUI')||node.children.map(find).find(Boolean));
      find(cc.director.getScene())._onStartBtn();
    });
    await page.waitForFunction(()=>gg.Game._isInit,null,{timeout:30000});
    assert.equal(await page.locator('#settings-toggle').isVisible(),false);assert.equal(await page.locator('#skills-toggle').isVisible(),false);
    assert.equal(await page.locator('#rank-toggle').isVisible(),false);
    assert.deepEqual(errors,[]);
    console.log(`PASS original settings clicks, nested offline menu, skill alignment/visibility, resize and pause at ${options.viewport.width}px DPR ${options.deviceScaleFactor}`);
    await context.close();
  }
  await browser.close();browser=null;
})().catch(async error=>{
  console.error(error);
  if (observedPage) console.log('FAILURE STATE',await observedPage.evaluate(()=>{
    const node=window.rd?.UI?.getDialogByName('homeActivity:prefab/setUI'),ui=node?.getComponent('SetUI');
    return {size:[innerWidth,innerHeight],paused:window.cc?.game.isPaused(),settingsActive:node?.activeInHierarchy,
      anim:ui?.isUIAnimPlaying,nativeAnim:ui?._uiAnim?.getState('common-Finish')?.isPlaying,
      nativeName:ui?._uiName,skillHidden:document.getElementById('skills-toggle').hidden,
      offlineHidden:document.getElementById('settings-toggle').hidden};
  }).catch(()=>null));
  await browser?.close();process.exitCode=1;
});
