/* Original JSON tables and mocked state only; no media/canvas reads. */
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const deployed = fs.existsSync(path.join(__dirname,'../rank.js'));
const root = path.resolve(__dirname,'..');
const file = 'import/53/53617ad6-4417-4765-a27e-c74b1637119e.fa7cb.json';
const entries = JSON.parse(fs.readFileSync(path.join(root,deployed?'assets/config':'subpackages/config',file),'utf8'))[5][0][2];
const names = '步卒,伍长,什长,屯长,校尉,都尉,裨将军,偏将军,虎威将军,元帅,诸侯,霸主,君主,皇帝,大帝,人皇,天帝,仙帝'.split(',');
const elements = {};
class Element {
  constructor() {this.open=false;this.options=[];this.events={};this.value='';}
  addEventListener(type,fn) {this.events[type]=fn;}
  showModal() {this.open=true;}
  close() {this.open=false;this.events.close?.();}
  replaceChildren() {this.options=[];}
  add(option) {this.options.push(option);}
}
const document = {getElementById:id => elements[id] ||= new Element()};
const account = new Map(), events=[], values={52:1,53:4,54:0,55:0,70:7,71:3,100:12,104:30};
let home=true, saves=0, reset=0, paused=false, randomCalls=0;
const state = {ValueType:{rankLv:52,ranStar:53},flushSaves() {saves++;},menuUI:{isHome:() => home,refresh() {},requestRefresh() {}},
  cc:{game:{isPaused:() => paused,pause() {paused=true;},resume() {paused=false;}}}};
class GuideMgr {
  isGuideLevel() {return !values[54];}
  resetGuideFirstMapData() {reset++;}
  getGuideFirstMapData() {return this.isGuideLevel() ? {tutorial:true} : null;}
}
class GameData {_getRoundTime() {return values[54] ? entries[values[52]].initialChallengeTime : 210;}}
class AiMatchBuilder {
  static reset() {reset++;}
  static build(id) {return {rankLv:id,baseStrategyLevel:entries[id].initialAiStrategyLevel};}
}
class GameMatchMgr {
  _getAiRankLv(player) {randomCalls++;return Math.min(18,player+1);}
  getMatchRankLv(player) {
    if(!this._aiProfile) {
      this._playerRankLv=values[52];this._aiRankLv=this._getAiRankLv(this._playerRankLv);
      this._aiProfile=AiMatchBuilder.build(this._aiRankLv);
    }
    return player?this._playerRankLv:this._aiRankLv;
  }
}
const window = {__offline:state,rd:{Event:{emit:(...args) => events.push(args)}},gg:{Value:{
  getCount:id => values[id] || 0,update(changes,source,replace) {
    assert.equal(replace,true,'current rank must be replaced, not incremented');
    for (const {valueType,count} of changes) values[valueType]=count;
  },saveValueType() {saves++;}
},App:{Account:{isInit:true,getValueByKey:key => account.get(key),saveValueByKey:(key,value) => account.set(key,value),Save() {saves++;}},
  DbRank:{maxRankLv:18,getRankLvData:id => entries[id]},GuideMgr:new GuideMgr(),GameMatchMgr:new GameMatchMgr()
}}};
vm.runInNewContext(fs.readFileSync(path.join(root,deployed?'rank.js':'web-shell/rank.js'),'utf8'),
  {window,document,Option:class {constructor(text,value) {Object.assign(this,{text,value});}}});
const rank=state.rank,patch=(name,value) => rank.patchExport(`chunks:///_virtual/${name}.ts`,value,name);
patch('GuideMgr',GuideMgr);patch('GuideMgr',GuideMgr);patch('GameData',GameData);patch('AiMatchBuilder',AiMatchBuilder);
patch('GameMatchMgr',GameMatchMgr);patch('GameMatchMgr',GameMatchMgr);
patch('GameEvents',{RANK_DATA_UPDATE:'rank-update'});
assert.throws(() => rank.selectRank(18),/加载/);
assert.throws(() => rank.selectOpponentRank(18),/加载/);
rank.initialize();
assert.equal(values[52],1,'no automatic changes to old saves');
assert.equal(window.gg.App.GuideMgr.isGuideLevel(),true);
assert.equal(new GameData()._getRoundTime(),210);
assert.deepEqual(Array.from(rank.listRanks(),data=>data.text),names);
assert.equal(rank.listRanks()[16].star,1000);assert.equal(rank.listRanks()[17].star,null);
// Opening and cancelling are drafts only; ESC/native close works too.
document.getElementById('rank-toggle').onclick();
assert.equal(elements['rank-select'].options.length,18);assert.equal(paused,true);
assert.equal(elements['opponent-rank-select'].options.length,19);assert.equal(elements['opponent-rank-select'].value,'0');
elements['rank-select'].value='18';elements['rank-select'].onchange();
elements['opponent-rank-select'].value='18';elements['opponent-rank-select'].onchange();
assert.match(elements['opponent-rank-description'].textContent,/对方固定为仙帝/);
assert.match(elements['rank-description'].textContent,/900 秒/);
document.getElementById('close-rank').onclick();assert.equal(paused,false);
assert.equal(values[52],1);assert.equal(account.size,0);
const protectedValues=()=>JSON.stringify([54,55,70,71,100,104].map(id=>values[id]));
const before=protectedValues();
for (const invalid of [0,19,-1,1.5,'18',NaN,null,Infinity]) {
  assert.throws(() => rank.selectRank(invalid),/有效段位/);
  assert.equal(values[52],1);assert.equal(account.size,0);
}
for (let id=1;id<=18;id++) {
  rank.selectRank(id);
  assert.equal(values[52],id);assert.equal(values[53],id===1?4:0);
  assert.equal(new GameData()._getRoundTime(),entries[id].initialChallengeTime);
  assert.equal(window.gg.App.GuideMgr.getGuideFirstMapData(),null);
  assert.equal(protectedValues(),before,'never invent matches or overwrite historical records');
}
assert(saves>0 && reset>0);assert.equal(window.gg.App.GameMatchMgr._aiProfile,null);
assert(events.some(event=>event[0]==='rank-update'));
values[53]=42;rank.selectRank(18);assert.equal(values[53],42,'same rank retains stars');
rank.selectRank(1);assert.equal(values[53],0,'high to low clears only current stars');
// Normal progression is not restored to the manual selection at initialization.
values[52]=2;values[53]=1;rank.initialize();assert.equal(values[52],2);assert.equal(values[53],1);
// Opponent settings do not alter player values, records, stars or other Account data.
assert.equal(rank.getOpponentRank(),0);
const playerBefore=JSON.stringify(values),match=window.gg.App.GameMatchMgr;
for(const id of [-1,19,1.5,'18',NaN,null,Infinity]) {
  const before=JSON.stringify([...account]);
  assert.throws(()=>rank.selectOpponentRank(id),/有效对方段位/);
  assert.equal(JSON.stringify([...account]),before);assert.equal(JSON.stringify(values),playerBefore);
}
randomCalls=0;
for(let id=1;id<=18;id++) {
  rank.selectOpponentRank(id);
  assert.equal(rank.getOpponentRank(),id);assert.equal(match.getMatchRankLv(false),id);
  assert.equal(match.getMatchRankLv(true),2);assert.equal(match._aiProfile.baseStrategyLevel,entries[id].initialAiStrategyLevel);
  assert.equal(JSON.stringify(values),playerBefore);assert.equal(randomCalls,0,'manual ranks bypass random jitter');
}
rank.selectOpponentRank(0);assert.equal(match.getMatchRankLv(false),3);assert.equal(randomCalls,1,'random mode calls the ORIGINAL method');
for(const invalid of [19,'18',-1,1.5]) {
  account.set('DbOfflineOpponentRank',invalid);match._aiProfile=null;
  assert.equal(rank.getOpponentRank(),0);assert.equal(match.getMatchRankLv(false),3,'malformed imported settings fall back to original matching');
}
rank.selectOpponentRank(18);
const settingsBefore=JSON.stringify([...account]),starsBefore=values[53];
for(const settings of [{playerRank:18,opponentRank:19},{playerRank:0,opponentRank:1},null]) {
  assert.throws(()=>rank.saveMatchSettings(settings));
  assert.equal(JSON.stringify([...account]),settingsBefore);assert.equal(values[53],starsBefore);assert.equal(values[52],2);
}
rank.saveMatchSettings({playerRank:13,opponentRank:1});assert.equal(values[52],13);assert.equal(values[53],0);
assert.equal(match.getMatchRankLv(false),1);assert.equal(match.getMatchRankLv(true),13);
values[52]=14;rank.initialize();assert.equal(values[52],14);assert.equal(rank.getOpponentRank(),1,'earned player progression does not reset the opponent');
rank.selectRank(18);assert.equal(rank.getOpponentRank(),1,'editing the player alone retains the opponent');
home=false;assert.throws(()=>rank.selectRank(13),/返回首页/);
assert.throws(()=>rank.selectOpponentRank(7),/返回首页/);assert.throws(()=>rank.saveMatchSettings({playerRank:1,opponentRank:1}),/返回首页/);
home=true;state.suspendSave=true;assert.throws(()=>rank.selectRank(13),/加载/);state.suspendSave=false;
paused=true;document.getElementById('rank-toggle').onclick();rank.close();assert.equal(paused,true,'retain an existing pause');
paused=false;state.flushSaves=()=>{state.storageError='quota';};assert.throws(()=>rank.selectRank(11),/存档写入失败/);
assert.throws(()=>rank.selectOpponentRank(13),/存档写入失败/);
// Removing the opt-in field (reset or importing an old save) restores tutorial behavior.
account.clear();values[54]=0;assert.equal(window.gg.App.GuideMgr.isGuideLevel(),true);assert.equal(new GameData()._getRoundTime(),210);
state.flushSaves=()=>{};rank.selectOpponentRank(18);
assert(!account.has('DbOfflineRankSelection'),'opponent-only editing must not claim the player rank was edited');
assert.equal(window.gg.App.GuideMgr.isGuideLevel(),false,'manual opponent uses full rank gameplay without inventing played matches');
assert.equal(values[54],0);assert.equal(new GameData()._getRoundTime(),entries[11].initialChallengeTime);
rank.selectOpponentRank(0);assert.equal(window.gg.App.GuideMgr.isGuideLevel(),true);assert.equal(new GameData()._getRoundTime(),210);
values[54]=9;assert.equal(window.gg.App.GuideMgr.isGuideLevel(),false);
assert.equal(new GameData()._getRoundTime(),entries[11].initialChallengeTime);
console.log('PASS 18 player/opponent ranks, original random fallback, real profile selection, validation, atomic drafts, stars/history isolation, pause and tutorial map/time');
