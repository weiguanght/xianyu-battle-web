/* Numeric lifecycle/gesture tests only. No media or canvas pixel inspection. */
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const elements = {}, events = {}, account = new Map(), timers = new Map();
let time = 0, timerId = 0, saves = 0, pooled = 0, originalEnds = 0, removedCards = 0;
class Element {
  constructor() {
    this.hidden = true; this.open = false; this.style = {}; this.events = {};
    const classes = this.classes = new Set();
    this.classList = {add:(...names)=>names.forEach(n=>classes.add(n)),remove:(...names)=>names.forEach(n=>classes.delete(n)),
      toggle:(name,on)=>on?classes.add(name):classes.delete(name)};
  }
  addEventListener(name,fn) {(this.events[name] ||= []).push(fn);}
  emit(name,props={}) {for(const fn of this.events[name] || []) fn({preventDefault(){},...props});}
  setPointerCapture(id) {this.capture=id;}
  hasPointerCapture(id) {return this.capture===id;}
  releasePointerCapture() {this.capture=null;this.emit('lostpointercapture');}
  getBoundingClientRect() {
    const left=parseFloat(this.style.left||0),top=parseFloat(this.style.top||0),width=parseFloat(this.style.width||390),height=parseFloat(this.style.height||844);
    return {left,top,width,height,right:left+width,bottom:top+height};
  }
}
const document = {hidden:false,getElementById:id=>elements[id] ||= new Element(),addEventListener:(name,fn)=>events[name]=fn};
const canvas=document.getElementById('GameCanvas');canvas.width=780;canvas.height=1688;
class UITransform {} class Camera {} class Vec3 {constructor(x,y,z){Object.assign(this,{x,y,z});}}
const cc={UITransform,Camera,Vec3,Node:{EventType:{TOUCH_CANCEL:'touch-cancel'}},game:{isPaused:()=>cc.paused}};
const cam={worldToScreen:p=>p};
const buy={isValid:true,activeInHierarchy:true,getComponent:()=>({getBoundingBoxToWorld:()=>({x:260,y:200,width:260,height:80})})};
const state={cc,SoldierType:{soldier:1,singleHero:2,hero:3},flushSaves(){}};
function manager(camp) {return {uow:camp,allSoldier:new Set(),allBattleSoldier:new Set(),_spawnedSoldiers:new Set(),_sessionVersion:1,_refreshColumnStats(){}};}
const game={_inGame:true,_isInit:true,_curGameNode:{getChildByName:()=>({getChildByName:()=>({getComponent:()=>cam})})},markSortDirty(){},
  Data:{get isInGame(){return game._inGame&&!game.stopped;}},player:{isPlayer:true},aiPlayer:{isPlayer:false}};
for(const camp of [game.player,game.aiPlayer]) {
  camp.soldierMgr=manager(camp);camp.bagMgr={_buyBtn:buy,grids:[],pendingGrids:[]};camp.requestPushRefresh=()=>{};
}
const window={__offline:state,gg:{Game:game,App:{Account:{isInit:true,getValueByKey:k=>account.get(k),saveValueByKey:(k,v)=>account.set(k,v),Save(){saves++;}}}},
  addEventListener:(name,fn)=>events[name]=fn,rd:{UI:{_dialogDict:new Map()},Pool:{putNode(node){
    pooled++;node.activeInHierarchy=false;
    if(node.unit){const u=node.unit;u.isDie=true;u.lifecycle++;u.uow.soldierMgr.allSoldier.delete(u);u.uow.soldierMgr.allBattleSoldier.delete(u);}
  }}}};
function advance(ms) {
  const target=time+ms;
  while(true) {
    const due=[...timers].filter(([,t])=>t.at<=target).sort((a,b)=>a[1].at-b[1].at||a[0]-b[0])[0];
    if(!due) break;time=due[1].at;timers.delete(due[0]);due[1].fn();
  }
  time=target;
}
const source=fs.existsSync(path.join(__dirname,'../trash.js'))?'../trash.js':'../web-shell/trash.js';
vm.runInNewContext(fs.readFileSync(path.join(__dirname,source),'utf8'),{window,document,innerWidth:390,innerHeight:844,
  setTimeout(fn,ms){const id=++timerId;timers.set(id,{fn,at:time+ms});return id;},clearTimeout:id=>timers.delete(id)});
const trash=state.trash,button=elements['battle-trash'],key='DbOfflineDeleteButton';
const clone=x=>JSON.parse(JSON.stringify(x));
assert.throws(()=>trash.getEnabled(),/加载/);assert.throws(()=>trash.saveEnabled(true),/加载/);
trash.initialize();assert.equal(trash.getEnabled(),false);assert.equal(account.size,0);assert.equal(button.hidden,true);
assert.throws(()=>trash.saveEnabled('true'));assert.equal(saves,0);
account.set(key,'true');assert.equal(trash.getEnabled(),false);account.clear();
trash.saveEnabled(true);assert.equal(button.hidden,false);assert(parseFloat(button.style.top)>744);
assert(button.getBoundingClientRect().bottom<=844);assert.equal(elements['delete-button-enabled'].disabled,false);
function unit(camp,type=1,entering=false) {
  const u={uow:camp,data:{type},lifecycle:1,node:{isValid:true,activeInHierarchy:true}};u.node.unit=u;u.node.getComponent=()=>u;
  camp.soldierMgr.allSoldier.add(u);if(!entering)camp.soldierMgr.allBattleSoldier.add(u);camp.soldierMgr._spawnedSoldiers.add(u.node);return u;
}
function reset() {
  for(const c of [game.player,game.aiPlayer]) {c.soldierMgr.allSoldier.clear();c.soldierMgr.allBattleSoldier.clear();c.soldierMgr._spawnedSoldiers.clear();}
}
const count=()=>[game.player.soldierMgr.allSoldier.size,game.aiPlayer.soldierMgr.allSoldier.size];
function fill() {reset();unit(game.player);unit(game.player,3,true);unit(game.aiPlayer);unit(game.aiPlayer,3);}
function pointer(type,props={}) {
  const r=button.getBoundingClientRect();button.emit(type,{pointerId:1,isPrimary:true,button:0,clientX:r.left+r.width/2,clientY:r.top+r.height/2,...props});
}
const tap=()=>{pointer('pointerdown');pointer('pointerup');button.emit('click',{detail:1});};
fill();tap();advance(319);assert.deepEqual(count(),[2,2]);advance(1);assert.deepEqual(count(),[0,2]);
fill();tap();advance(120);tap();advance(500);assert.deepEqual(count(),[2,0],'double-click never clears the player first');
fill();pointer('pointerdown');advance(649);assert.deepEqual(count(),[2,2]);advance(1);assert.deepEqual(count(),[0,0]);
unit(game.player);unit(game.aiPlayer);pointer('pointerup');button.emit('click',{detail:1});advance(500);assert.deepEqual(count(),[1,1],'hold executes once, never a trailing single');
fill();tap();advance(100);pointer('pointerdown');advance(650);assert.deepEqual(count(),[0,0]);pointer('pointerup');advance(500);
fill();pointer('pointerdown');pointer('pointermove',{clientX:0});advance(900);pointer('pointerup');assert.deepEqual(count(),[2,2]);
pointer('pointerdown');pointer('pointercancel');advance(900);assert.deepEqual(count(),[2,2]);
pointer('pointerdown');events.blur();advance(900);assert.deepEqual(count(),[2,2]);
tap();trash.saveEnabled(false);advance(500);assert.deepEqual(count(),[2,2]);assert.equal(button.hidden,true);
trash.saveEnabled(true);tap();elements.settings.open=true;trash.refresh();advance(500);assert.deepEqual(count(),[2,2]);
elements.settings.open=false;trash.refresh();cc.paused=true;trash.refresh();assert.equal(button.hidden,true);cc.paused=false;trash.refresh();
const popup={name:'setUI',isValid:true,activeInHierarchy:true};window.rd.UI._dialogDict.set('set',popup);trash.refresh();assert.equal(button.hidden,true);
popup.activeInHierarchy=false;trash.refresh();assert.equal(button.hidden,false);
fill();button.emit('click',{detail:0});advance(320);assert.deepEqual(count(),[0,2],'keyboard activation works');
console.log('PASS single/double/hold separation, no trailing action, canceled movement/pointer/blur, disabled/modal/paused gates, keyboard and anchored layout');
reset();const ally=unit(game.player,3,true),enemy=unit(game.aiPlayer,3),corpse=unit(game.player);corpse.node.activeInHierarchy=false;
game.player.soldierMgr.allSoldier.delete(corpse);game.player.soldierMgr.allBattleSoldier.delete(corpse);
game.player.soldierMgr._spawnedSoldiers.add(enemy.node);const version=game.player.soldierMgr._sessionVersion;
assert.deepEqual(clone(trash.clearBattle('player')),{player:1,opponent:0});assert.equal(ally.lifecycle,2);assert.equal(enemy.node.activeInHierarchy,true);
assert.equal(game.player.soldierMgr._sessionVersion,version+1);assert.deepEqual(clone(trash.clearBattle('player')),{player:0,opponent:0});
assert.throws(()=>trash.clearBattle('invalid'));assert.equal(enemy.node.activeInHierarchy,true);
assert.deepEqual(clone(trash.clearBattle('opponent')),{player:0,opponent:1});
console.log('PASS live and entering soldiers/heroes, original pool cleanup, current ownership of transferred/reused nodes, idempotence and spawn-session invalidation');
class DragColumn {
  constructor(){this.node={worldPosition:{x:390,y:152,z:0},isValid:true,activeInHierarchy:true};}
  touchStart(camp,column){this._uow=camp;this._bagColumn=column;}
  touchMove(){} touchEnd(){originalEnds++;}
  _hideLink(){} _removeSelf(){window.rd.Pool.putNode(this.node);}
}
class BagTouchCtl {_touchEnd(){this.drag.touchEnd();}}
const patch=(name,value)=>trash.patchExport('chunks:///_virtual/'+name+'.ts',value,name);
patch('DragColumn',DragColumn);patch('DragColumn',DragColumn);patch('BagTouchCtl',BagTouchCtl);
function card({shop=false,locked=false,ani=false}={}) {
  const c={uow:game.player,node:{isValid:true,activeInHierarchy:true},data:{isBag:shop,isInteractionLocked:locked,isAni:ani}};
  c.bindGrid={bindColumn:c,refreshSelect(){}};game.player.bagMgr[shop?'pendingGrids':'grids'].push(c.bindGrid);
  c.unBingGrid=function(){removedCards++;this.bindGrid.bindColumn=null;this.bindGrid=null;this.node.activeInHierarchy=false;};return c;
}
let col=card(),drag=new DragColumn();drag.touchStart(game.player,col);drag.touchMove();assert(button.classes.has('is-drop-target'));
assert(button.classes.has('is-dragging'));drag.touchEnd();assert.equal(removedCards,1);assert.equal(col.bindGrid,null);assert(!button.classes.has('is-dragging'));assert.equal(originalEnds,0);
for(const options of [{shop:true},{locked:true},{ani:true}]) {
  const before=removedCards;col=card(options);drag=new DragColumn();drag.touchStart(game.player,col);drag.touchMove();drag.touchEnd();assert.equal(removedCards,before);
}
col=card();drag=new DragColumn();drag.touchStart(game.player,col);const ctl=new BagTouchCtl();ctl.drag=drag;ctl._touchEnd({type:'touch-cancel'});assert.equal(removedCards,1);
col=card();drag=new DragColumn();drag.touchStart(game.player,col);ctl.drag=drag;
ctl._touchEnd({type:'touch-cancel',getEventCode:()=> 'touch-end'});assert.equal(removedCards,2,'normal release outside source card is not an OS cancellation');
col=card();drag=new DragColumn();drag.touchStart(game.player,col);trash.saveEnabled(false);drag.touchEnd();assert.equal(removedCards,2);
trash.saveEnabled(true);col=card();drag=new DragColumn();drag.node.worldPosition.x=0;drag.touchStart(game.player,col);drag.touchEnd();assert.equal(removedCards,2);
assert.equal(originalEnds,6);console.log('PASS deployed-card drop, normal drag fallback, no shop-card/locked-card deletion, canceled and disabled drops, and idempotent module patches');
col=card();col.data.changeSelectState=()=>{};drag=new DragColumn();drag.touchStart(game.player,col);
Object.assign(ctl,{_touchID:1,_dragColumn:drag,_bagColumn:col,_uow:col.uow});
ctl._touchEnd({type:'touch-cancel',getEventCode:()=> 'touch-cancel',getID:()=>1});
assert.equal(ctl._touchID,-1);assert.equal(ctl._dragColumn,null);assert(col.bindGrid);assert.equal(originalEnds,6);
assert.equal(drag.node.activeInHierarchy,false,'real cancellation only recycles the preview, never commits placement');
elements['delete-button-enabled'].checked=false;elements['delete-button-enabled'].emit('change');assert.equal(trash.getEnabled(),false);
trash.refreshSettings();assert.equal(elements['delete-button-enabled'].checked,false);
state.suspendSave=true;assert.throws(()=>trash.saveEnabled(true),/加载/);state.suspendSave=false;
state.flushSaves=()=>state.storageError='quota';assert.throws(()=>trash.saveEnabled(true),/存档写入失败/);assert.equal(trash.getEnabled(),true);
account.clear();trash.refreshSettings();trash.refresh();assert.equal(button.hidden,true);
assert(pooled>0);console.log('PASS persistence/defaults/invalid imported switch, immediate setting changes and storage failure');
