/* Original JSON and mocked numeric state only; no media or canvas reads. */
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.resolve(__dirname,'..'), deployed = fs.existsSync(path.join(root,'cheats.js'));
const dataFile = 'import/8b/8bc39207-1ba2-47d9-b145-cac46faa5cb1.2b779.json';
const tables = JSON.parse(fs.readFileSync(path.join(root,deployed?'assets/config':'subpackages/config',dataFile),'utf8'))[5][0][2];
const T = {soldier:1,singleHero:2,hero:3,block:4,prop:5};
const heroes = Object.values(tables).filter(d=>d.type===T.hero);
assert.equal(heroes.length,13);assert(heroes.every(d=>d.compose.length===5));
const defaultSettings = {customGrid:false,gridCount:28,heroesOnly:false,recruitMode:'hero',customLevel:false,recruitLevel:1};
const key = 'DbOfflineGameplayCheats', account = new Map(), elements = {};
const clone = x=>JSON.parse(JSON.stringify(x));
let saveCount=0, flushCount=0, triggerCount=0, unlockCount=0;
class Element {
  constructor() {this.events={};this.disabled=false;}
  addEventListener(name,fn) {this.events[name]=fn;}
}
const document = {getElementById:id=>elements[id] ||= new Element()};
const config = {bagConfig:{gridSizeCnt:[7,4],shopGridCount:5,heroExp:[10,20,40,80,160]}};
const state = {SoldierType:T,flushSaves() {flushCount++;}};
const window = {__offline:state,gg:{App:{
  Account:{isInit:true,getValueByKey:k=>account.get(k),saveValueByKey:(k,v)=>account.set(k,v),Save() {saveCount++;}},
  DbSoldier:{getHeroSoldierData:()=>heroes,getSoldierData:id=>tables[id]}
}}};
class BagMgrBase {
  constructor() {
    this.uow=null;this.calls=0;this.resets=0;this.randomCalls=0;
    this.bagShopMgr={resetLastRefreshBoostedSingleHeroFlags:()=>this.resets++,refresh:()=>{this.randomCalls++;return [[11,1],[201,2],[501,2],[502,1],[21,2]];}};
  }
  preload(uow) {this.uow=uow;this.gridKeys=this._getInitGridKeys();this.obstacles=this._getInitObstacleGridKeys();return 'preloaded';}
  exitGame() {this.uow=null;return 'exited';}
  _getInitGridKeys() {return ['2_0','3_0'];}
  _getInitObstacleGridKeys() {return ['0_0'];}
  refreshBagShop(data,skip) {this.calls++;this.skip=skip;this._shopData=data?data.map(r=>[r[0],r[1]]):this.bagShopMgr.refresh();return this._shopData;}
}
class PlayerBagMgr extends BagMgrBase {}
class AiBagMgr extends BagMgrBase {}
class BagColumn {
  init(uow,id,lv,grid,isShop) {
    this.uow=uow;this.bindGrid=grid;
    this.data={value:id,lv,table:tables[id],weaponID:0,isBag:!!isShop};
    this.battleColumn={_defaultCreateTrigger() {triggerCount++;}};
    this._setBackParentAndScale();return 'initialized';
  }
  _setBackParentAndScale() {this.data.isBag=this.bindGrid.shop;return 'settled';}
}
vm.runInNewContext(fs.readFileSync(path.join(root,deployed?'cheats.js':'web-shell/cheats.js'),'utf8'),{window,document});
const cheats=state.cheats, patch=(name,value)=>cheats.patchExport(`chunks:///_virtual/${name}.ts`,value,name);
patch('MapConfig',config);patch('BagMgrBase',BagMgrBase);patch('BagMgrBase',BagMgrBase);
patch('PlayerBagMgr',PlayerBagMgr);patch('PlayerBagMgr',PlayerBagMgr);patch('BagColumn',BagColumn);patch('BagColumn',BagColumn);
assert.throws(()=>cheats.getSettings(),/加载/);assert.throws(()=>cheats.saveSettings(defaultSettings),/加载/);
cheats.initialize();assert.equal(account.size,0,'old saves must not be rewritten');
assert.deepEqual(clone(cheats.getSettings()),defaultSettings);
const all={...defaultSettings,customGrid:true,heroesOnly:true,customLevel:true,recruitLevel:5};
const tableBefore=JSON.stringify(tables),configBefore=JSON.stringify(config);
for (const bad of [null,[],{}, {...all,customGrid:1},{...all,heroesOnly:'true'},
  ...[0,6,-1,2.5,'5',NaN,Infinity,null].map(recruitLevel=>({...all,recruitLevel})),
  ...[0,29,-1,1.5,'28',NaN,Infinity,null,undefined].map(gridCount=>({...all,gridCount})),
  ...['soldier',3,'',null,undefined].map(recruitMode=>({...all,recruitMode}))]) {
  assert.throws(()=>cheats.saveSettings(bad));assert.equal(account.size,0);assert.equal(saveCount,0);
  account.set(key,bad);assert.deepEqual(clone(cheats.getSettings()),defaultSettings,'malformed imports fail closed');account.clear();
}
const uow=()=>({isPlayer:true,soldierMgr:{unLockSolider(id,weapon) {assert(tables[id]);assert.equal(weapon,tables[id].defaultWeaponID);unlockCount++;}}});
function preload(bag,player=true) {const unit=uow();unit.isPlayer=player;unit.bagMgr=bag;assert.equal(bag.preload(unit),'preloaded');return unit;}
for(let bits=0;bits<8;bits++) {
  const settings={...defaultSettings,customGrid:!!(bits&1),heroesOnly:!!(bits&2),customLevel:!!(bits&4),recruitLevel:3};
  cheats.saveSettings(settings);
  const bag=new PlayerBagMgr(),unit=preload(bag);
  assert.equal(bag.gridKeys.length,settings.customGrid?28:2);assert.equal(bag.obstacles.length,settings.customGrid?0:1);
  if(settings.customGrid) {assert.equal(new Set(bag.gridKeys).size,28);assert(bag.gridKeys.includes('0_0')&&bag.gridKeys.includes('6_3'));}
  const rows=bag.refreshBagShop(null,true);
  assert.equal(bag.calls,1,'patch is idempotent');assert.equal(bag.skip,true);
  if(settings.heroesOnly) {assert(rows.every(([id,lv])=>tables[id].type===T.hero&&lv===(settings.customLevel?3:1)));assert.equal(new Set(rows.map(r=>r[0])).size,5);}
  else {assert.equal(rows[0][1],settings.customLevel?3:1);assert.equal(rows[1][1],settings.customLevel?3:2);assert.deepEqual(clone(rows.slice(2,4)),[[501,2],[502,1]],'props and blocks keep original levels');}
  const ai=new AiBagMgr();preload(ai,false);
  assert.deepEqual(ai.gridKeys,['2_0','3_0']);assert.deepEqual(ai.obstacles,['0_0']);
  assert.deepEqual(clone(ai.refreshBagShop()),[[11,1],[201,2],[501,2],[502,1],[21,2]]);
  const shop={shop:true},column=new BagColumn();column.init(unit,settings.heroesOnly?301:11,3,shop,true);
  const beforeTrigger=triggerCount,beforeUnlock=unlockCount;
  column.bindGrid={shop:false};assert.equal(column._setBackParentAndScale(),'settled');
  assert.equal(triggerCount-beforeTrigger,settings.heroesOnly?1:0);assert.equal(unlockCount-beforeUnlock,settings.heroesOnly?1:0);
  column._setBackParentAndScale();column.bindGrid=shop;column._setBackParentAndScale();column.bindGrid={shop:false};column._setBackParentAndScale();
  assert.equal(triggerCount-beforeTrigger,settings.heroesOnly?1:0,'moving/redeploying never grants another initial hero');
  column.init(ai.uow,301,3,shop,true);column.bindGrid={shop:false};column._setBackParentAndScale();
  assert.equal(triggerCount-beforeTrigger,settings.heroesOnly?1:0,'pooled nodes must not leak the player marker into AI');
}
console.log('PASS all 8 independent combinations, 28-grid bounds, player/AI isolation and once-only direct hero deployment');
// Every count is exact, in bounds, connected and monotonic from the entrance.
let previous=[];
for(let count=1;count<=28;count++) {
  cheats.saveSettings({...defaultSettings,customGrid:true,gridCount:count});
  const bag=new PlayerBagMgr();preload(bag);
  const keys=Array.from(bag.gridKeys),set=new Set(keys),visited=new Set(['3_0']),queue=['3_0'];
  assert.equal(keys.length,count);assert.equal(set.size,count);assert(keys.includes('3_0'));assert(previous.every(k=>set.has(k)));
  assert(keys.every(k=>/^[0-6]_[0-3]$/.test(k)));assert.equal(bag.obstacles.length,0);
  for(let i=0;i<queue.length;i++) {
    const [x,y]=queue[i].split('_').map(Number);
    for(const k of [`${x-1}_${y}`,`${x+1}_${y}`,`${x}_${y-1}`,`${x}_${y+1}`]) {
      if(set.has(k)&&!visited.has(k)) {visited.add(k);queue.push(k);}
    }
  }
  assert.equal(visited.size,count,'no isolated cells at any requested count');previous=keys;
}
// Backwards-compatible old saves keep 28 cells + complete heroes without a
// write at initialization. New fields with invalid values cannot use migration.
const legacy={fullGrid:true,heroesOnly:true,customLevel:true,recruitLevel:3};
account.set(key,legacy);const legacySaveCount=saveCount;
cheats.initialize();assert.equal(saveCount,legacySaveCount);
assert.deepEqual(clone(cheats.getSettings()),{...defaultSettings,customGrid:true,heroesOnly:true,customLevel:true,recruitLevel:3});
assert.equal(account.get(key),legacy);
const legacyBag=new PlayerBagMgr();preload(legacyBag);assert.equal(legacyBag.gridKeys.length,28);
assert(legacyBag.refreshBagShop().every(([id,lv])=>tables[id].type===3&&lv===3));
for(const bad of [{...legacy,fullGrid:1},{...legacy,gridCount:0},{...legacy,recruitMode:'soldier'}]) {
  account.set(key,bad);assert.deepEqual(clone(cheats.getSettings()),defaultSettings);
}
// All 22 letters are offered exclusively; their original half-hero experience
// remains the responsibility of ColumnData. No direct hero unlock/spawn marker.
for(const lv of [1,3,5]) {
  cheats.saveSettings({...defaultSettings,customGrid:true,gridCount:9,heroesOnly:true,recruitMode:'singleHero',customLevel:true,recruitLevel:lv});
  const bag=new PlayerBagMgr(),unit=preload(bag),seen=new Set();
  for(let i=0;i<100;i++) {
    const rows=bag.refreshBagShop();assert.equal(rows.length,5);assert.equal(new Set(rows.map(r=>r[0])).size,5);
    for(const [id,level] of rows) {assert.equal(tables[id].type,2);assert.equal(level,lv);seen.add(id);}
  }
  assert.equal(seen.size,22);
  const col=new BagColumn(),beforeTrigger=triggerCount,beforeUnlock=unlockCount;
  col.init(unit,201,lv,{shop:true},true);col.bindGrid={shop:false};col._setBackParentAndScale();
  assert.equal(triggerCount,beforeTrigger);assert.equal(unlockCount,beforeUnlock,'letters never bypass the original composition rule');
  cheats.saveSettings({...all,gridCount:1});
  assert.equal(bag._getInitGridKeys().length,9);assert(bag.refreshBagShop().every(([id,level])=>tables[id].type===2&&level===lv));
}
console.log('PASS every 1–28 count, connected entrance layout, legacy saves, all 22 letters, both modes and immutable round snapshots');
cheats.saveSettings(all);const bag=new PlayerBagMgr();preload(bag);
const seen=new Set();
for(let i=0;i<100;i++) for(const [id,lv] of bag.refreshBagShop()) {seen.add(id);assert.equal(lv,5);}
assert.equal(seen.size,13,'all heroes available, not only the original ordinary/letter pool');
cheats.saveSettings(defaultSettings);
assert.equal(bag._getInitGridKeys().length,28,'saving during combat must not change the round snapshot');
assert(bag.refreshBagShop().every(([id,lv])=>tables[id].type===T.hero&&lv===5));
assert.equal(bag.exitGame(),'exited');preload(bag);assert.equal(bag.gridKeys.length,2);
assert.equal(bag.refreshBagShop()[0][0],11,'next round restores original recruitment');
for(const lv of [1,3,5]) {
  cheats.saveSettings({...defaultSettings,customLevel:true,recruitLevel:lv});preload(bag);
  const input=[[11,2],[201,2],[301,2],[501,2],[502,2]],before=JSON.stringify(input);
  const rows=bag.refreshBagShop(input);
  assert.deepEqual(clone(rows.slice(0,3)),[[11,lv],[201,lv],[301,lv]]);
  assert.deepEqual(clone(rows.slice(3)),[[501,2],[502,2]]);assert.equal(JSON.stringify(input),before);
}
assert.equal(JSON.stringify(tables),tableBefore);assert.equal(JSON.stringify(config),configBefore);
assert(saveCount>0&&flushCount===saveCount);
cheats.refreshSettings();elements['cheat-custom-grid'].checked=true;elements['cheat-recruit-level'].value='99';
const savedBefore=JSON.stringify([...account]);elements['cheats-form'].onsubmit({preventDefault() {}});
assert.match(elements['cheats-status'].textContent,/1–5/);assert.equal(JSON.stringify([...account]),savedBefore);
elements.settings.events.close();assert.equal(elements['cheat-custom-grid'].checked,false);assert.equal(elements['cheat-recruit-level'].value,'5');
elements['cheat-custom-level'].checked=false;elements['cheat-custom-level'].onchange();assert.equal(elements['cheat-recruit-level'].disabled,true);
assert.equal(elements['cheat-grid-count'].disabled,true);assert.equal(elements['cheat-recruit-mode'].disabled,true);
elements['cheat-custom-grid'].checked=true;elements['cheat-custom-grid'].onchange();assert.equal(elements['cheat-grid-count'].disabled,false);
elements['cheat-heroes-only'].checked=true;elements['cheat-heroes-only'].onchange();assert.equal(elements['cheat-recruit-mode'].disabled,false);
elements['cheat-grid-count'].value='8';elements['cheat-recruit-mode'].value='singleHero';
elements['cheats-form'].onsubmit({preventDefault() {}});
assert.equal(cheats.getSettings().gridCount,8);assert.equal(cheats.getSettings().recruitMode,'singleHero');
elements['cheat-grid-count'].value='29';const beforeInvalid=JSON.stringify([...account]);elements['cheats-form'].onsubmit({preventDefault() {}});
assert.match(elements['cheats-status'].textContent,/1–28/);assert.equal(JSON.stringify([...account]),beforeInvalid);
state.suspendSave=true;assert.throws(()=>cheats.saveSettings(all),/加载/);state.suspendSave=false;
state.flushSaves=()=>{state.storageError='quota';};assert.throws(()=>cheats.saveSettings(all),/存档写入失败/);
account.clear();assert.deepEqual(clone(cheats.getSettings()),defaultSettings);
console.log('PASS validation, malformed/old saves, original random levels, untouched props/tables, round snapshots, pooled nodes, cancellation, persistence and storage failure');
