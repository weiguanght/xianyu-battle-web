/* Pure text/state tests: no browser, images, audio or canvas readback. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const elements = {};
const document = {getElementById:id => elements[id] ||= {
  hidden:true, open:false, addEventListener() {}, close() {this.open = false;}
}};
const V = {coin:100,refreshCoin:101,diamond:102,adFreeTicket:103,energy:104,adFreeTicketBox:105,people:106};
const data = new Map(), events = [];
const entries = [
  {value:101,type:1,text:'巨大'}, {value:102,type:1,text:'冰冻'},
  {value:201,type:2,text:'灵丹'}, {value:206,type:2,text:'杜康酒',passive:{game:[{valueType:104,count:10}]}}
];
class SkillData {}
class ValueTypeData {}
class HomeUI {show() {} _onDisabled() {}}
const keys = {activeSkill:'DbActiveSkill',passiveSkill:'DbPassiveSkill'};
function service(values = {}) {
  return {values, getCount:id => values[id] || 0, update:changes => {
    for (const {valueType, count} of changes) values[valueType] = (values[valueType] || 0) + count;
  }, saveValueType() {}};
}
const values = service({52:3,54:19,100:0,104:30,106:500}), player = service({101:5}), ai = service({101:2});
const bag = {1101:0,1501:3}, weapons = [{value:1101},{value:1501}];
const Account = {isInit:true,getValueByKey:(k, fallback) => data.get(k) ?? fallback,
  saveValueByKey:(k,v) => data.set(k,v),Save() {}};
const db = {getSkillData:id => entries.find(entry => entry.value === id)};
Object.defineProperties(db, {
  activeSkill:{get:() => data.get(keys.activeSkill) || [0,0,-1,-1,-1,-1]},
  passiveSkill:{get:() => data.get(keys.passiveSkill) || [0,0,0,0,0,0]}
});
const state = {menuUI:{setHome:ui => {document.getElementById('skills-toggle').hidden = !ui;},refresh() {}},ValueType:V,flushSaves() {},cc:{game:{isPaused:() => false,pause() {},resume() {}}}};
const window = {__offline:state,gg:{Value:values,App:{Account,DbShopData:db,DbSoldier:{
  getAllWeaponData:() => weapons,getWeaponCount:id => bag[id] || 0,addWeapon:(id,n) => bag[id] = (bag[id] || 0) + n
}},Game:{_inGame:true,_isInit:true,player:{service:player,bagMgr:{uow:{}}},aiPlayer:{service:ai}}},
  rd:{Event:{emit:(...args) => events.push(args)}}, tableMgr:{get:Type => ({items:(Type === SkillData ? entries : [
    {value:3201,text:'嘎嘎飞解锁卡'}, {value:3251,text:'头像框',isReplace:true}, {value:3300,text:'矿产掉落次数'}
  ]).map(entry => ({entry}))})}};
const path = require('node:path');
const source = fs.existsSync(path.join(__dirname,'../sandbox.js')) ? '../sandbox.js' : '../web-shell/sandbox.js';
vm.runInNewContext(fs.readFileSync(path.join(__dirname,source),'utf8'), {window,document});
const sandbox = state.sandbox, patch = (name,value,key=name) => sandbox.patchExport(`chunks:///_virtual/${name}.ts`,value,key);
patch('SkillData',SkillData);patch('ValueTypeData',ValueTypeData);patch('DbKeyEnum',keys);patch('GameEvents',{
  FORCE_UPDATE_PROP:'prop',FLY_ANIM_FINISH:'fly',LUCK_SHOP_SKILL_CHANGED:'skills'
});patch('HomeUI',HomeUI);
assert.throws(() => sandbox.refillResources(), /加载/);
assert.equal(values.getCount(100),0,'no automatic resource changes');
sandbox.initialize();
const home = new HomeUI();home.node = {isValid:true,activeInHierarchy:true};home._subPrefab = {};home.show();
assert.equal(elements['skills-toggle'].hidden,false);
sandbox.refillResources();
for (const id of [...Object.values(V),3201]) assert.equal(values.getCount(id),sandbox.maxResources);
assert.equal(values.getCount(52),3);assert.equal(values.getCount(54),19);
assert.equal(values.getCount(3251),0);assert.equal(values.getCount(3300),0);
assert.equal(player.getCount(101),sandbox.maxResources);assert.equal(ai.getCount(101),2);
assert(Object.values(bag).every(n => n === sandbox.maxResources));
sandbox.refillResources();assert.equal(bag[1501],sandbox.maxResources,'refills must be idempotent');
values.values[100] += 50;sandbox.refillResources();assert.equal(values.getCount(100),sandbox.maxResources+50);
const selected = {active:[101,102],passive:[201,0,0,0,0,0]};
sandbox.saveLoadout(selected);
const before = JSON.stringify([...data]);
for (const bad of [
  {...selected,active:[101,101]}, {...selected,active:[201,0]}, {...selected,active:[999,0]},
  {...selected,passive:[206,0,0,0,0,0]}, {...selected,active:[101]}, {...selected,active:['101',0]}
]) {
  assert.throws(() => sandbox.saveLoadout(bad));
  assert.equal(JSON.stringify([...data]),before,'invalid draft must not partially overwrite the save');
}
const coin = values.getCount(100), energy = values.getCount(104);
sandbox.useInstantSkill(206);assert.equal(values.getCount(104),energy+10);assert.equal(values.getCount(100),coin);
assert.equal(JSON.stringify(sandbox.getLoadout()),JSON.stringify(selected));
class DbShopData {resetDailySkill() {Account.saveValueByKey(keys.activeSkill,[0,0,-1,-1,-1,-1]);Account.saveValueByKey(keys.passiveSkill,[0,0,0,0,0,0]);}}
patch('DbShopData',DbShopData);new DbShopData().resetDailySkill();
assert.equal(JSON.stringify(sandbox.getLoadout()),JSON.stringify(selected));
class PlayerBagMgr {init() {this.uow.service.update([{valueType:101,count:1}]);}}
patch('PlayerBagMgr',PlayerBagMgr);
const next = new PlayerBagMgr();next.uow = {isPlayer:true,service:service()};next.init();assert.equal(next.uow.service.getCount(101),sandbox.maxResources);
const enemy = new PlayerBagMgr();enemy.uow = {isPlayer:false,service:service()};enemy.init();assert.equal(enemy.uow.service.getCount(101),1);
const empty = {active:[0,0],passive:[0,0,0,0,0,0]};sandbox.saveLoadout(empty);new DbShopData().resetDailySkill();
assert.equal(JSON.stringify(sandbox.getLoadout()),JSON.stringify(empty));
home._onDisabled();assert.equal(elements['skills-toggle'].hidden,true);
assert.throws(() => sandbox.saveLoadout(selected), /返回首页/);assert.throws(() => sandbox.useInstantSkill(206), /返回首页/);
// Old saves opt out of food changes, and stale exited players are never refilled.
values.values[101] = 0;next.uow.service = service();next.init();assert.equal(next.uow.service.getCount(101),1);
window.gg.Game._inGame = false;player.values[101] = 7;sandbox.refillResources();assert.equal(player.getCount(101),7);
home.show();state.flushSaves = () => {state.storageError = 'quota';};
assert.throws(() => sandbox.saveLoadout(selected), /存档写入失败/);
console.log('PASS resource caps, opt-in food, AI isolation, all-or-nothing validation, free skills, daily persistence, clearing and storage failure');
