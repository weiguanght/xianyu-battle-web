/* Real game: DOM text, original numeric state, JSON saves and requests only.
 * No screenshots, canvas pixels, image/audio/video inspection. */
const assert = require('node:assert/strict'), fs = require('node:fs/promises');
const {chromium} = require(process.env.PLAYWRIGHT_PATH || 'playwright-core');
const base = process.env.GAME_URL || 'http://localhost:8765/';
const names = '步卒,伍长,什长,屯长,校尉,都尉,裨将军,偏将军,虎威将军,元帅,诸侯,霸主,君主,皇帝,大帝,人皇,天帝,仙帝'.split(',');
let browser,page;
function assertRoundTime(time,configured,expected) {
  assert.equal(configured,expected);
  // The live countdown can tick while native transitions / assertions run.
  assert(time<=expected && time>=expected-5,`unexpected countdown ${time} for ${expected}s round`);
}
async function battle() {
  await page.waitForFunction(()=>window.__offline?.started && window.gg?.Game?._isInit && gg.Game._inGame,null,{timeout:30000});
  await page.waitForTimeout(600); // Allow the original HomeUI hide animation to finish before exiting again.
}
async function home() {
  await page.waitForFunction(()=>[...window.rd?.UI?._dialogDict?.values()||[]].some(n=>n.name==='homeUI' && n.activeInHierarchy),null,{timeout:30000});
  await page.waitForTimeout(600);
  // The original game auto-opens its luck shop after the first non-tutorial
  // return. Close that existing popup, just as a player can; never disable it.
  await page.evaluate(()=>{for(const [key,node] of rd.UI._dialogDict) if(node.name==='luckShopUI') rd.UI.hideDialog(key);});
  await page.locator('#rank-toggle').waitFor({state:'visible',timeout:30000});
  await page.waitForFunction(()=>!cc.game.isPaused());
  await page.waitForTimeout(600); // Native homepage entrance/widgets and deferred rewards.
}
async function launchHome() {
  await page.waitForFunction(()=>window.__offline?.started && (!document.getElementById('rank-toggle').hidden
    || window.gg?.Game?._isInit && gg.Game._inGame),null,{timeout:30000});
  if (await page.evaluate(()=>document.getElementById('rank-toggle').hidden)) await page.evaluate(()=>gg.Game.exitGame(0));
  await home();
}
async function choose(id,opponent) {
  await page.click('#rank-toggle');await page.selectOption('#rank-select',String(id));
  if(opponent!==undefined) await page.selectOption('#opponent-rank-select',String(opponent));
  await page.click('#save-rank');assert.match(await page.textContent('#rank-status'),/已保存/);
  await page.click('#close-rank');await home();
}
async function openOffline() {
  await page.evaluate(()=>rd.UI.showDialog('homeActivity:prefab/setUI'));await page.click('#settings-toggle');
}
async function closeOffline() {
  await page.click('#close-settings');await page.waitForFunction(()=>!cc.game.isPaused());
  await page.evaluate(()=>rd.UI.hideDialog('homeActivity:prefab/setUI'));await home();
}
async function start() {
  await page.evaluate(()=>{
    const find=n=>n.activeInHierarchy&&(n.getComponent('HomeUI')||n.children.map(find).find(Boolean));
    find(cc.director.getScene())._onStartBtn();
  });await battle();
}
(async()=>{
  browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
  const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true});
  page=await context.newPage();const errors=[],missing=[],remote=[],api=[];
  page.on('pageerror',e=>errors.push(e.stack));page.on('console',m=>{if(m.type()==='error') errors.push(m.text());});
  page.on('response',r=>{if(r.status()>=400) missing.push([r.status(),r.url()]);});
  page.on('request',r=>{
    if (/^https?:/.test(r.url()) && new URL(r.url()).origin!==new URL(base).origin) remote.push(r.url());
    if (r.method()!=='GET' || /\/api\//.test(r.url())) api.push(r.url());
  });page.on('dialog',d=>d.accept());
  await page.goto(base);await battle();assert.equal(await page.locator('#rank-toggle').isVisible(),false);
  await page.evaluate(()=>gg.Game.exitGame(0));await home();
  const original=await page.evaluate(()=>({current:__offline.rank.getCurrent(),records:[54,55,56,57,70,71].map(id=>gg.Value.getCount(id)),
    resources:[100,101,102,103,104,105,106].map(id=>gg.Value.getCount(id)),skills:__offline.sandbox.getLoadout()}));
  assert.equal(original.records[0],0,'test starts before any completed battle');
  await page.click('#rank-toggle');
  assert.deepEqual(await page.locator('#rank-select option').allTextContents(),names);
  assert.deepEqual(await page.locator('#opponent-rank-select option').allTextContents(),['随机匹配（原规则）',...names]);
  await page.selectOption('#rank-select','18');await page.selectOption('#opponent-rank-select','18');await page.click('#close-rank');await home();
  assert.deepEqual(await page.evaluate(()=>__offline.rank.getCurrent()),original.current,'unsaved cancellation must not change rank');
  assert.equal(await page.evaluate(()=>gg.App.Account.getValueByKey('DbOfflineRankSelection',null)),null);
  assert.equal(await page.evaluate(()=>__offline.rank.getOpponentRank()),0,'unsaved opponent draft retains original random matching');
  // Every option is selectable; invalid IDs do not touch the save or resources.
  await page.evaluate(()=>{for(let id=1;id<=18;id++) __offline.rank.selectRank(id);});
  const selected=await page.evaluate(()=>({current:__offline.rank.getCurrent(),records:[54,55,56,57,70,71].map(id=>gg.Value.getCount(id)),
    resources:[100,101,102,103,104,105,106].map(id=>gg.Value.getCount(id)),skills:__offline.sandbox.getLoadout()}));
  assert.deepEqual(selected.current,{value:18,stars:0});assert.deepEqual(selected.records,original.records);
  assert.deepEqual(selected.resources,original.resources);assert.deepEqual(selected.skills,original.skills);
  const invalid=await page.evaluate(()=>{
    const messages=[];for(const id of [0,19,1.5,'18']) {try {__offline.rank.selectRank(id);}catch(e){messages.push(e.message);}}
    return {messages,current:__offline.rank.getCurrent()};
  });assert.equal(invalid.messages.length,4);assert.deepEqual(invalid.current,selected.current);
  await page.click('#rank-toggle');assert.match(await page.textContent('#rank-current'),/仙帝/);await page.click('#close-rank');await home();
  console.log('PASS all 18 original ranks, cancel, validation, no resource/skill/record changes');
  // Check real transitions, original AI profile and actual initial obstacles,
  // not just a changed homepage label. Match AI retains its original ±10% range.
  for (const id of [18,1,11,12,13]) {
    await choose(id);await start();
    const snapshot=await page.evaluate(()=>{
      const match=gg.App.GameMatchMgr,bag=gg.Game.player.bagMgr,ai=match.getMatchRankLv(false),rank=match.getMatchRankLv(true);
      const data=gg.App.DbRank.getRankLvData(rank),aiData=gg.App.DbRank.getRankLvData(ai);
      return {rank,ai,time:gg.Game.Data.curRoundTime,configuredTime:gg.Game.Data._getRoundTime(),expectedTime:data.initialChallengeTime,
        map:bag._getInitGridKeys(),expectedMap:data.initGridKeys,
        obstacles:bag.obstacleMapGrids.length,expectedObstacles:(data.initObstacleGridKeys||[]).length,
        profileRank:match._aiProfile.rankLv,strategy:match._aiProfile.baseStrategyLevel,expectedStrategy:aiData.initialAiStrategyLevel,
        guide:gg.App.GuideMgr.getGuideFirstMapData(),records:[54,55,56,57].map(id=>gg.Value.getCount(id)),
        hidden:document.getElementById('rank-toggle').hidden};
    });
    assert.equal(snapshot.rank,id);assert(snapshot.ai>=Math.max(1,Math.round(id*.9)) && snapshot.ai<=Math.min(18,Math.round(id*1.1)));
    assert.equal(snapshot.profileRank,snapshot.ai);assert.equal(snapshot.strategy,snapshot.expectedStrategy);
    assertRoundTime(snapshot.time,snapshot.configuredTime,snapshot.expectedTime);assert.deepEqual(snapshot.map,snapshot.expectedMap);
    assert.equal(snapshot.obstacles,snapshot.expectedObstacles);assert.equal(snapshot.guide,null);assert.equal(snapshot.hidden,true);
    assert.deepEqual(snapshot.records,original.records.slice(0,4));
    assert.match(await page.evaluate(()=>{try {__offline.rank.selectRank(7);}catch(e){return e.message;}}),/返回首页/);
    await page.evaluate(()=>gg.Game.exitGame(0));await home();
    console.log(`PASS actual ${names[id-1]} battle: ${snapshot.expectedTime}s, AI rank ${snapshot.ai}, rank map and obstacles`);
  }
  // Fix both extremes and a middle rank, checking the real AI service,
  // original generated plans and unchanged player-based maps/time.
  for(const [playerRank,opponentRank] of [[1,18],[18,1],[13,17],[18,0]]) {
    await choose(playerRank,opponentRank);await start();
    const snapshot=await page.evaluate(()=>{
      const match=gg.App.GameMatchMgr,ai=gg.Game.aiPlayer,rank=match.getMatchRankLv(false),data=gg.App.DbRank.getRankLvData(rank);
      const player=gg.App.DbRank.getRankLvData(match.getMatchRankLv(true)),profile=match._aiProfile;
      const side=rd.Utils.getNodeByName(match._ani.node,'ai');
      const label=rd.Utils.getNodeComponent(side,'rankLvLbl',__offline.cc.Label);
      return {player:match.getMatchRankLv(true),ai:rank,serviceRank:ai.service.getCount(52),historyRank:ai.service.getCount(70),
        matchLabel:label?.string,expectedLabel:data.text,
        profileRank:profile.rankLv,strategy:profile.baseStrategyLevel,expectedStrategy:data.initialAiStrategyLevel,
        weights:profile.weaponPlan.gradeWeights,expectedWeights:data.aiWeaponGradeWeight||{},
        active:ai.skillMgr._activeSkillItems.map(item=>item.skillID),expectedActive:profile.skillPlan.activeSkillIds,
        passive:ai.skillMgr._passiveSkillItems.map(item=>item._skillID),expectedPassive:profile.skillPlan.passiveSkillIds,
        time:gg.Game.Data.curRoundTime,configuredTime:gg.Game.Data._getRoundTime(),expectedTime:player.initialChallengeTime,
        map:gg.Game.player.bagMgr._getInitGridKeys(),expectedMap:player.initGridKeys};
    });
    assert.equal(snapshot.player,playerRank);
    if(opponentRank) assert.equal(snapshot.ai,opponentRank);
    else assert(snapshot.ai>=16 && snapshot.ai<=18,'returning to random restores the original range');
    assert.equal(snapshot.serviceRank,snapshot.ai);assert.equal(snapshot.historyRank,snapshot.ai);assert.equal(snapshot.profileRank,snapshot.ai);
    assert.equal(snapshot.matchLabel,snapshot.expectedLabel,'original matching screen must show the chosen opponent');
    assert.equal(snapshot.strategy,snapshot.expectedStrategy);assert.deepEqual(snapshot.weights,snapshot.expectedWeights);
    assert.deepEqual(snapshot.active,snapshot.expectedActive);assert.deepEqual(snapshot.passive,snapshot.expectedPassive);
    assertRoundTime(snapshot.time,snapshot.configuredTime,snapshot.expectedTime);assert.deepEqual(snapshot.map,snapshot.expectedMap);
    assert.match(await page.evaluate(()=>{try{__offline.rank.selectOpponentRank(1);}catch(e){return e.message;}}),/返回首页/);
    await page.evaluate(()=>gg.Game.exitGame(0));await home();
    console.log(`PASS real player ${playerRank}/opponent ${opponentRank||'random'}: AI service, strategy, weapons, skills and player map/time`);
  }
  await choose(13,18);
  const beforeOpponent=await page.evaluate(()=>({values:[52,53,54,55,70,71,100,104].map(id=>gg.Value.getCount(id)),skills:__offline.sandbox.getLoadout()}));
  await page.evaluate(()=>__offline.rank.selectOpponentRank(1));
  assert.deepEqual(await page.evaluate(()=>({values:[52,53,54,55,70,71,100,104].map(id=>gg.Value.getCount(id)),skills:__offline.sandbox.getLoadout()})),beforeOpponent);
  // Keep the original star thresholds and historical-best update on earned
  // progression. Choosing a lower rank must not erase those existing records.
  await choose(1);
  const progress=await page.evaluate(()=>{
    const win=gg.App.DbRank.changeRankStar(5),loss=gg.App.DbRank.changeRankStar(-1);
    return {win,loss,best:[70,71].map(id=>gg.Value.getCount(id)),opponent:__offline.rank.getOpponentRank()};
  });assert.equal(progress.win.rankLv,2);assert.equal(progress.win.rankStar,0);
  assert.equal(progress.opponent,1);
  assert.equal(progress.loss.rankLv,1);assert.equal(progress.loss.rankStar,4);
  await choose(1);assert.deepEqual(await page.evaluate(()=>__offline.rank.getCurrent()),{value:1,stars:4});
  await choose(18);await choose(1);assert.deepEqual(await page.evaluate(()=>[70,71].map(id=>gg.Value.getCount(id))),progress.best);
  await choose(13,18);await page.reload();await launchHome();assert.equal(await page.evaluate(()=>__offline.rank.getCurrent().value),13);
  assert.equal(await page.evaluate(()=>__offline.rank.getOpponentRank()),18);
  console.log('PASS original win/loss star progression, same-rank stars, high-to-low historical records and reload');
  await openOffline();const pending=page.waitForEvent('download');await page.click('#export-save');
  const download=await pending,buffer=await fs.readFile(await download.path());assert.equal(JSON.parse(buffer).game,'xianyu-offline');
  await closeOffline();await choose(11,1);await openOffline();const load=page.waitForEvent('load');
  await page.locator('#import-save').setInputFiles({name:'rank.json',mimeType:'application/json',buffer});
  await load;await launchHome();assert.equal(await page.evaluate(()=>__offline.rank.getCurrent().value),13);
  assert.equal(await page.evaluate(()=>gg.App.Account.getValueByKey('DbOfflineRankSelection')),true);
  assert.equal(await page.evaluate(()=>__offline.rank.getOpponentRank()),18);
  await openOffline();await page.click('#cache-offline');
  await page.waitForFunction(()=>__offline.cacheReady || !document.getElementById('cache-offline').disabled,null,{timeout:180000});
  assert.equal(await page.evaluate(()=>__offline.cacheReady),true);await closeOffline();
  await context.setOffline(true);await page.reload();await launchHome();
  assert.equal(await page.evaluate(()=>__offline.rank.getCurrent().value),13);await choose(12);await start();
  const offlineTime=await page.evaluate(()=>({time:gg.Game.Data.curRoundTime,configured:gg.Game.Data._getRoundTime()}));
  assertRoundTime(offlineTime.time,offlineTime.configured,900);assert.equal(await page.evaluate(()=>gg.App.GameMatchMgr.getMatchRankLv(true)),12);
  assert.equal(await page.evaluate(()=>gg.App.GameMatchMgr.getMatchRankLv(false)),18);
  await page.evaluate(()=>gg.Game.exitGame(0));await home();
  await openOffline();const resetLoad=page.waitForEvent('load');await page.click('#reset-save');await resetLoad;await battle();
  assert.equal(await page.evaluate(()=>gg.Value.getCount(52)),1);
  assert.equal(await page.evaluate(()=>gg.App.Account.getValueByKey('DbOfflineRankSelection',null)),null);
  assert.equal(await page.evaluate(()=>gg.App.Account.getValueByKey('DbOfflineOpponentRank',null)),null);
  assert.equal(await page.evaluate(()=>__offline.rank.getOpponentRank()),0);
  assert.equal(await page.evaluate(()=>gg.App.GuideMgr.isGuideLevel()),true);
  const tutorialTime=await page.evaluate(()=>({time:gg.Game.Data.curRoundTime,configured:gg.Game.Data._getRoundTime()}));
  assertRoundTime(tutorialTime.time,tutorialTime.configured,210);
  assert.deepEqual(errors,[]);assert.deepEqual(missing,[]);assert.deepEqual(remote,[]);assert.deepEqual(api,[]);
  console.log('PASS player/opponent export/import, full offline cache/reload/select/battle, and reset restores original random tutorial');
  await browser.close();browser=null;
})().catch(async error=>{
  console.error(error);
  if(page) console.log('FAILURE STATE',await page.evaluate(()=>({current:window.__offline?.rank?.ready?__offline.rank.getCurrent():null,
    status:document.getElementById('rank-status').textContent,home:window.__offline?.menuUI?.isHome(),game:window.gg?.Game?._isInit,
    paused:window.cc?.game.isPaused(),inGame:window.gg?.Game?._inGame,
    dialogs:[...window.rd?.UI?._dialogDict?.values()||[]].filter(n=>n.activeInHierarchy).map(n=>({name:n.name,z:n.zIndex,index:n.getSiblingIndex()}))})).catch(()=>null));
  await browser?.close();process.exitCode=1;
});
