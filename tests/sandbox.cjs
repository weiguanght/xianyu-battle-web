/* Real game integration; inspect DOM text, saves and numeric state only.
 * Never capture screenshots, read canvas pixels or inspect media. */
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {chromium} = require(process.env.PLAYWRIGHT_PATH || 'playwright-core');
const base = process.env.GAME_URL || 'http://localhost:8765/';
let browser, page;
async function battle() {
  await page.waitForFunction(() => window.__offline?.started && window.gg?.Game?._isInit && gg.Game._inGame
    && gg.Game.player?.bagMgr?.pendingGrids?.every(grid => grid.bindColumn?.node?.activeInHierarchy), null, {timeout:30000});
  await page.waitForTimeout(600); // Let original HomeUI transitions finish before synthetic API exits.
}
async function home() {
  await page.waitForFunction(() => window.__offline?.started && !document.getElementById('skills-toggle').hidden, null, {timeout:30000});
  await page.waitForTimeout(600);
}
async function launchHome() {
  // Unfinished tutorial saves naturally launch a fresh battle after reload.
  await page.waitForFunction(() => window.__offline?.started && (!document.getElementById('skills-toggle').hidden
    || window.gg?.Game?._isInit && gg.Game._inGame), null, {timeout:30000});
  if (await page.evaluate(() => document.getElementById('skills-toggle').hidden)) await page.evaluate(() => gg.Game.exitGame(0));
  await home();
}
async function openOffline() {
  await page.evaluate(() => rd.UI.showDialog('homeActivity:prefab/setUI'));
  await page.click('#settings-toggle');
}
async function closeOffline() {
  await page.click('#close-settings');
  await page.waitForFunction(() => !cc.game.isPaused());
  await page.evaluate(() => rd.UI.hideDialog('homeActivity:prefab/setUI'));
}
async function invokeHome(method) {
  await page.evaluate(method => {
    const find = node => node.activeInHierarchy && (node.getComponent('HomeUI') || node.children.map(find).find(Boolean));
    const ui = find(cc.director.getScene());if (!ui) throw new Error('No HomeUI');return ui[method]();
  },method);
}
async function choose(loadout) {
  for (const [kind, ids] of Object.entries(loadout)) {
    for (let i=0;i<ids.length;i++) await page.selectOption(`#${kind}-skill-${i}`,String(ids[i]));
  }
  await page.click('#save-skills');
  assert.match(await page.textContent('#skills-status'), /已免费保存/);
}
const selected = {active:[107,101],passive:[201,202,203,204,205,207]};
(async () => {
  browser = await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH ? {executablePath:process.env.CHROMIUM_PATH} : {})});
  const context = await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true});
  page = await context.newPage();
  const errors=[],missing=[],remote=[],api=[];
  page.on('pageerror',e => {errors.push(e.stack);console.error(e.stack);});
  page.on('console',m => {if (m.type()==='error') errors.push(m.text());});
  page.on('request',r => {
    if (/^https?:/.test(r.url()) && new URL(r.url()).origin !== new URL(base).origin) remote.push(r.url());
    if (r.method() !== 'GET' || /\/api\//.test(r.url())) api.push(r.url());
  });
  page.on('response',r => {if (r.status()>=400) missing.push([r.status(),r.url()]);});
  page.on('dialog',d => d.accept());
  await page.goto(base);await battle();
  assert.equal(await page.locator('#skills-toggle').isVisible(),false,'skill entry is homepage-only');
  const original = await page.evaluate(() => ({rank:gg.Value.getCount(52),total:gg.Value.getCount(54),coin:gg.Value.getCount(100),aiFood:gg.Game.aiPlayer.service.getCount(101)}));
  assert.equal(original.coin,0,'fresh saves are not automatically filled');
  await openOffline();
  const aiBeforeRefill = await page.evaluate(() => gg.Game.aiPlayer.service.getCount(101));
  await page.click('#fill-resources');
  assert.match(await page.textContent('#resource-status'), /全部 38 种武器/);
  const full = await page.evaluate(() => ({
    counts:[100,101,102,103,104,105,106,3201].map(id => gg.Value.getCount(id)),
    weapons:gg.App.DbSoldier.getAllWeaponData().map(data => gg.App.DbSoldier.getWeaponCount(data.value)),
    rank:gg.Value.getCount(52),total:gg.Value.getCount(54),food:gg.Game.player.service.getCount(101),
    aiFood:gg.Game.aiPlayer.service.getCount(101),max:__offline.sandbox.maxResources
  }));
  assert(full.counts.every(n => n === full.max));assert(full.weapons.every(n => n === full.max));
  assert.equal(full.rank,original.rank);assert.equal(full.total,original.total);
  assert.equal(full.food,full.max);assert.equal(full.aiFood,aiBeforeRefill);
  await page.click('#fill-resources');
  assert(await page.evaluate(() => gg.App.DbSoldier.getAllWeaponData().every(data => gg.App.DbSoldier.getWeaponCount(data.value) === __offline.sandbox.maxResources)));
  await closeOffline();
  await page.evaluate(() => gg.Game.exitGame(0));await home();
  await page.click('#skills-toggle');
  assert.equal(await page.evaluate(() => cc.game.isPaused()),true);
  const catalog = await page.evaluate(() => ({
    all:__offline.sandbox.listSkills().map(data => ({value:data.value,type:data.type,instant:!!data.passive?.game})),
    active:[...document.getElementById('active-skill-0').options].map(option => Number(option.value)),
    passive:[...document.getElementById('passive-skill-0').options].map(option => Number(option.value)),
    instant:[...document.querySelectorAll('#instant-skills button')].map(button => Number(button.dataset.skillId))
  }));
  assert.equal(catalog.all.length,23);
  assert.deepEqual(catalog.active.filter(Boolean),catalog.all.filter(data => data.type===1).map(data => data.value));
  assert.deepEqual(catalog.passive.filter(Boolean),catalog.all.filter(data => data.type===2&&!data.instant).map(data => data.value));
  assert.deepEqual(catalog.instant,[206]);
  const beforeFree = await page.evaluate(() => ({coin:gg.Value.getCount(100),energy:gg.Value.getCount(104),rewards:__offline.rewards}));
  await page.click('#instant-skills button');
  assert.equal(await page.evaluate(() => gg.Value.getCount(104)),beforeFree.energy+10);
  // Every available equipped skill can be saved without shop prices or draws.
  await page.evaluate(() => {
    for (const data of __offline.sandbox.listSkills().filter(data => !data.passive?.game)) {
      const draft = {active:[0,0],passive:[0,0,0,0,0,0]};
      draft[data.type===1?'active':'passive'][0]=data.value;
      __offline.sandbox.saveLoadout(draft);
    }
  });
  await choose(selected);
  const afterFree = await page.evaluate(() => ({coin:gg.Value.getCount(100),rewards:__offline.rewards,loadout:__offline.sandbox.getLoadout()}));
  assert.equal(afterFree.coin,beforeFree.coin);assert.equal(afterFree.rewards,beforeFree.rewards);
  assert.deepEqual(afterFree.loadout,selected);
  await page.click('#close-skills');
  await page.waitForFunction(() => !cc.game.isPaused()); // Native dialog close events are queued.
  console.log('PASS all 23 original skills available, free selection/instant reward, 8 resource types and 38 weapon inventories');

  await invokeHome('_onStartBtn');await battle();
  const effects = await page.evaluate(() => {
    const p=gg.Game.player, ai=gg.Game.aiPlayer;
    return {active:p.skillMgr._activeSkillItems.map(item => item.skillID),passive:p.skillMgr._passiveSkillItems.map(item => item._skillID),
      self:[5301,5303,5304,5305,5306].map(id => p.service.getCount(id)),enemy:ai.service.getCount(5302),global:gg.Game.Data.service.getCount(5307),
      food:p.service.getCount(101),hidden:document.getElementById('skills-toggle').hidden};
  });
  assert.deepEqual(effects.active,selected.active);assert.deepEqual(effects.passive,selected.passive);
  assert.deepEqual(effects.self,[1000,500,1,50,5]);assert.equal(effects.enemy,500);assert.equal(effects.global,100);
  assert(effects.food>=full.max);assert.equal(effects.hidden,true);
  const used = await page.evaluate(() => {
    const p=gg.Game.player, hp=p.curHP, atk=p.service.getCount(5308);
    const result=p.skillMgr.tryUseSkill(107);
    return {result,hpBefore:hp,hpAfter:p.curHP,atkBefore:atk,atkAfter:p.service.getCount(5308)};
  });
  assert.equal(used.result,true);assert(used.hpAfter<used.hpBefore);assert.equal(used.atkAfter-used.atkBefore,100);
  // tryUseSkill starts a lazy original audio request. Unlike a real settings
  // exit, the direct API below can unload its Bundle in the very next task.
  // Await loaded metadata, not media contents, before that artificial exit.
  await page.waitForFunction(() => !!rd.Audio._currentAudio?._clipDict['gameSkill:sound/' + gg.App.DbShopData.getSkillData(107).releaseSound]);
  assert.match(await page.evaluate(() => {
    try {__offline.sandbox.saveLoadout({active:[0,0],passive:[0,0,0,0,0,0]});} catch (e) {return e.message;}
  }), /返回首页/);
  await page.evaluate(() => gg.Game.exitGame(0));await home();
  await page.evaluate(() => gg.App.DbShopData.resetDailySkill());
  assert.deepEqual(await page.evaluate(() => __offline.sandbox.getLoadout()),selected);
  await page.reload();await launchHome();
  assert.deepEqual(await page.evaluate(() => __offline.sandbox.getLoadout()),selected);
  console.log('PASS original battle skill icons, active skill use, passive effects, food on next battle, homepage-only editing and daily/reload persistence');

  // Cover the other five passive effects in a second real battle.
  await page.click('#skills-toggle');
  await page.click('#clear-skills');
  const remaining = {active:[102,111],passive:[208,209,210,211,212,0]};
  await choose(remaining);await page.click('#close-skills');
  await invokeHome('_onStartBtn');await battle();
  assert.deepEqual(await page.evaluate(() => ({
    self:[5313,5312,5310].map(id => gg.Game.player.service.getCount(id)),
    enemy:[5311,5309].map(id => gg.Game.aiPlayer.service.getCount(id))
  })),{self:[5000,200,1000],enemy:[2,200]});
  await page.evaluate(() => gg.Game.exitGame(0));await home();
  await page.click('#skills-toggle');await page.click('#clear-skills');
  await page.click('#close-skills'); // Unsaved clearing must not alter the actual loadout.
  assert.deepEqual(await page.evaluate(() => __offline.sandbox.getLoadout()),remaining);

  await openOffline();
  const pending = page.waitForEvent('download');await page.click('#export-save');
  const download = await pending, buffer = await fs.readFile(await download.path()); // JSON only.
  assert.equal(JSON.parse(buffer).game,'xianyu-offline');
  await closeOffline();await page.click('#skills-toggle');
  await page.click('#clear-skills');await page.click('#save-skills');await page.click('#close-skills');
  await page.evaluate(() => gg.App.DbShopData.resetDailySkill());
  assert.deepEqual(await page.evaluate(() => __offline.sandbox.getLoadout()),{active:[0,0],passive:[0,0,0,0,0,0]});
  await openOffline();
  const importLoad = page.waitForEvent('load');
  await page.locator('#import-save').setInputFiles({name:'sandbox.json',mimeType:'application/json',buffer});
  await importLoad;await launchHome();
  assert.deepEqual(await page.evaluate(() => __offline.sandbox.getLoadout()),remaining);
  assert(await page.evaluate(() => gg.App.DbSoldier.getAllWeaponData().every(data => gg.App.DbSoldier.getWeaponCount(data.value)===__offline.sandbox.maxResources)));
  await openOffline();await page.click('#cache-offline');
  await page.waitForFunction(() => __offline.cacheReady || !document.getElementById('cache-offline').disabled, null, {timeout:180000});
  assert.equal(await page.evaluate(() => __offline.cacheReady),true);
  await context.setOffline(true);await page.reload();await launchHome();
  assert.deepEqual(await page.evaluate(() => __offline.sandbox.getLoadout()),remaining);
  await page.click('#skills-toggle');await choose(remaining);await page.click('#close-skills');
  await openOffline();await page.click('#fill-resources');
  assert.match(await page.textContent('#resource-status'), /并保存到本机/);
  await closeOffline();
  console.log('PASS new controls and saved loadout after complete offline cache and disconnected reload');
  await openOffline();const resetLoad = page.waitForEvent('load');await page.click('#reset-save');
  await resetLoad;await battle();
  assert.equal(await page.evaluate(() => gg.Value.getCount(100)),0);
  assert.equal(await page.evaluate(() => gg.App.Account.getValueByKey('DbOfflineSkillLoadout',null)),null);
  assert(await page.evaluate(() => gg.App.DbSoldier.getAllWeaponData().every(data => gg.App.DbSoldier.getWeaponCount(data.value)===0)));
  console.log('PASS all passive effects, replacing full slots, unsaved cancellation, clearing, export/import and full reset');
  if(missing.length) console.log('MISSING RESOURCES',missing);
  assert.deepEqual(errors,[]);assert.deepEqual(missing,[]);assert.deepEqual(remote,[]);assert.deepEqual(api,[]);
  await browser.close();browser=null;
})().catch(async error => {
  console.error(error);
  if (page) console.log('FAILURE STATE',await page.evaluate(() => ({ready:window.__offline?.sandbox?.ready,
    resourceStatus:document.getElementById('resource-status').textContent,skillStatus:document.getElementById('skills-status').textContent,
    game:window.gg?.Game?._isInit,home:!document.getElementById('skills-toggle').hidden})).catch(() => null));
  await browser?.close();process.exitCode=1;
});
