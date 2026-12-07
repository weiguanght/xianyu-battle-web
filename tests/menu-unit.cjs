/* Numeric menu projection and lifecycle tests. No browser/media APIs. */
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const elements = {}, documentEvents = {}, windowEvents = {}, frameCallbacks = [];
const document = {
  getElementById:id => elements[id] ||= {hidden:true,open:false,style:{},events:{},addEventListener(type,fn) {this.events[type] = fn;}},
  addEventListener:(type,fn) => {documentEvents[type] = fn;}
};
const canvas = document.getElementById('GameCanvas');canvas.width=780;canvas.height=1688;
canvas.getBoundingClientRect = () => ({left:0,top:0,width:390,height:844});
class UITransform {}
class Camera {}
class Vec3 {constructor(x,y,z) {Object.assign(this,{x,y,z});}}
const cam = {worldToScreen:point => point};
const parent = {}, root = (name,z=0,index=0) => ({name,isValid:true,activeInHierarchy:true,parent,zIndex:z,getSiblingIndex:() => index});
const setButton = {...root('setBtn'),getComponent:() => ({getBoundingBoxToWorld:() => ({x:32,y:1440,width:96,height:96})})};
const settingRoot = {...root('setBtnRoot'),getChildByName:() => ({position:{y:36}}),getComponent:() => ({
  convertToWorldSpaceAR:p => new Vec3(390+p.x,800+p.y,p.z)
})};
class UIManager {
  constructor() {this._dialogDict=new Map();}
  _handleDialog(node) {this._dialogDict.set(node.name,node);}
  hideDialog(name) {const node=this._dialogDict.get(name);if (node) node.activeInHierarchy=false;}
}
class SetUI {
  show() {} onDisable() {} _onCloseBtn() {} getUIAniName() {return 'start';}
}
const cc = {Camera,UITransform,Vec3,find:() => ({getComponent:() => cam}),
  Director:{EVENT_AFTER_DRAW:'draw',EVENT_AFTER_SCENE_LAUNCH:'launch'},
  Animation:{EventType:{FINISHED:'finished'}},view:{on() {}},director:{on() {},once:(event,fn) => frameCallbacks.push(fn)}};
const window = {__offline:{cc,sandbox:{ready:true},rank:{ready:true,close() {}}},addEventListener:(type,fn) => {windowEvents[type]=fn;},
  rd:{UI:new UIManager(),Utils:{getNodeByName:() => setButton}}};
const source = fs.existsSync(path.join(__dirname,'../menu.js')) ? '../menu.js' : '../web-shell/menu.js';
vm.runInNewContext(fs.readFileSync(path.join(__dirname,source),'utf8'),{window,document,innerWidth:390});
const menu=window.__offline.menuUI;
menu.patchExport('chunks:///_virtual/UIManager.ts',window.rd.UI,'default');
menu.patchExport('chunks:///_virtual/SetUI.ts',SetUI,'SetUI');
const home={node:root('homeUI'),_subPrefab:{}};
window.rd.UI._dialogDict.set('homeUI',home.node);menu.setHome(home);
assert.equal(elements['settings-toggle'].hidden,true);
assert.equal(elements['skills-toggle'].hidden,false);
assert.equal(elements['rank-toggle'].hidden,false);assert.equal(menu.isHome(),true);
assert(parseFloat(elements['rank-toggle'].style.top)>parseFloat(elements['skills-toggle'].style.top)+parseFloat(elements['skills-toggle'].style.height));
assert(Math.abs(parseFloat(elements['skills-toggle'].style.top)-130)<.001,'skill entry is below the settings button, not at a fixed page corner');
assert(Math.abs(parseFloat(elements['skills-toggle'].style.left)-6.4)<.001);
const popup=root('avatarSelectUI',500,1);window.rd.UI._handleDialog(popup);
assert.equal(elements['skills-toggle'].hidden,true,'a popup above home hides the DOM entry');
assert.equal(elements['rank-toggle'].hidden,true);assert.equal(menu.isHome(),false);
window.rd.UI.hideDialog(popup.name);assert.equal(elements['skills-toggle'].hidden,false);
const setting=new SetUI();setting.node=root('setUI',500,2);setting._setBtnRoot=settingRoot;
window.rd.UI._dialogDict.set('setUI',setting.node);setting.show();
assert.equal(elements['skills-toggle'].hidden,true);assert.equal(elements['settings-toggle'].hidden,false);
assert.equal(parseFloat(elements['settings-toggle'].style.left),150);
assert.equal(parseFloat(elements['settings-toggle'].style.width),90);
elements.settings.open=true;menu.refresh();assert.equal(elements['settings-toggle'].hidden,true);
elements.settings.open=false;elements.settings.events.close();assert.equal(elements['settings-toggle'].hidden,false);
setting._onCloseBtn();assert.equal(elements['settings-toggle'].hidden,true,'hide immediately during native close animation');
setting.node.activeInHierarchy=false;setting.onDisable();assert.equal(elements['skills-toggle'].hidden,false);
elements['rank-dialog'].open=true;menu.refresh();assert.equal(elements['skills-toggle'].hidden,true);assert.equal(elements['rank-toggle'].hidden,true);
assert.equal(menu.isHome(),true,'a DOM draft dialog still has home underneath');
elements['rank-dialog'].open=false;elements['rank-dialog'].events.close();assert.equal(elements['rank-toggle'].hidden,false);
menu.setHome(null);assert.equal(elements['skills-toggle'].hidden,true);
assert.equal(elements['rank-toggle'].hidden,true);assert.equal(menu.isHome(),false);
// Layout is driven by bounded menu/resize callbacks, not intervals or scene scans.
assert(windowEvents.resize);assert(documentEvents.fullscreenchange);assert(frameCallbacks.length<=1);
for (const fn of frameCallbacks.splice(0)) fn();
console.log('PASS nested offline menu, native settings anchor, popup/battle visibility, close animation, resize hooks and bounded event-driven layout');
