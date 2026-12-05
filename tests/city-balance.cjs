/* Code/numbers only: execute the original config and battle model without
 * rendering, loading, inspecting, or decoding any media. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const adapter = path.join(root, fs.existsSync(path.join(root,'subgame.js')) ? 'subgame.js' : 'web-shell/subgame.js');
const source = fs.readFileSync(path.join(root,'assets/start-scene/index.1ac7b.js'),'utf8');
const elements = new Map();
const window = {__offline:{}};
const context = vm.createContext({window, console, setTimeout, clearTimeout, setInterval, clearInterval,
  document:{getElementById(id) {if (!elements.has(id)) elements.set(id,{}); return elements.get(id);}}});
vm.runInContext(fs.readFileSync(adapter,'utf8'), context);
const city = window.__offline.subgame;
const declarations = new Map(), moduleValues = new Map();
context.System = {register(name, deps, declare) {declarations.set(name,{deps,declare});}};
const moduleName = name => 'chunks:///_virtual/' + name + '.ts';
for (const name of ['BattleConfig','BattleFlow']) {
  const start = source.indexOf('System.register("' + moduleName(name) + '"');
  assert(start >= 0);
  const end = source.indexOf('System.register(',start+30);
  vm.runInContext(source.slice(start,end < 0 ? source.length : end).replace(/,\s*$/, ';'),context);
}
const clone = value => JSON.parse(JSON.stringify(value));
const cc = {cclegacy:{_RF:{push() {},pop() {}}}};
const helpers = {
  createForOfIteratorHelperLoose(iterable) {const it = iterable[Symbol.iterator](); return () => it.next();},
  extends:Object.assign,
  createClass(type, properties) {for (const {key,...descriptor} of properties) Object.defineProperty(type.prototype,key,{...descriptor,configurable:true}); return type;}
};
let originalLevels;
function load(name) {
  const key = moduleName(name), record = declarations.get(key), values = {};
  const declaration = record.declare((key,value) => {
    if (name === 'BattleConfig' && key === 'LEVELS') originalLevels = clone(value);
    city.patchExport(moduleName(name),value,key);
    values[key] = value;
    return value;
  });
  record.deps.forEach((dep,i) => declaration.setters[i](dep === 'cc' ? cc : dep.includes('rollupPlugin') ? helpers : moduleValues.get(moduleName('BattleConfig'))));
  declaration.execute(); moduleValues.set(key,values); return values;
}
const B = load('BattleConfig'), {BattleFlow} = load('BattleFlow');
assert.equal(city.balance.growthMultiplier,7.5);
assert.equal(city.balance.growthExponent,Math.log10(7.5));
assert.equal(city.balance.startProgress,undefined);
const report = [];
for (let index=0; index<B.LEVELS.length; index++) {
  const level=B.LEVELS[index], plan=city.balance.plans[index], flow=new BattleFlow();
  flow.start(index);
  const stats=clone(flow.stats), waves=clone(level.waves);
  for (const wave of level.waves) {
    const expected=city.balance.enemyHp(index,wave.monsterId,wave.hp);
    assert(Number.isInteger(expected) && expected>0 && expected<=wave.hp);
    flow._spawnMonster(wave.monsterId,1,0,1,wave.hp);
    const enemy=flow.monsters.at(-1);
    assert.equal(enemy.hp,expected);
    assert.equal(enemy.maxHp,expected);
    flow._damageMonster(enemy,1,false);
    assert.equal(enemy.hp,expected-1);
    assert.equal(enemy.maxHp,expected,'damage must not reapply growth scaling');
  }
  for (const [kind,base] of Object.entries(plan.anchors)) {
    const id=level.waves.find(w=>(w.count===1?'boss':'minion')===kind).monsterId;
    assert.equal(city.balance.enemyHp(index,id,base),base,'initial family HP stays original');
    assert.equal(city.balance.enemyHp(index,id,base*10),Math.round(base*7.5));
  }
  const last=level.waves.at(-1), expected=city.balance.enemyHp(index,last.monsterId,last.hp);
  for (const progress of [0,0.15,0.25,0.7,0.9]) {
    flow.start(index);
    flow.monstersKilled=Math.floor(flow.monstersTotal*progress);
    flow._spawnMonster(last.monsterId,1,0,1,last.hp);
    assert.equal(flow.monsters.at(-1).maxHp,expected,'growth is global, independent of progress/retries');
  }
  assert.equal(flow.hp,B.HP_MAX);
  assert.deepEqual(clone(flow.stats),stats);
  assert.deepEqual(clone(level.waves),waves);
  report.push({level:index+1,anchors:clone(plan.anchors),finalHp:{before:last.hp,after:expected}});
}
assert.deepEqual(clone(B.LEVELS),originalLevels,'keep original counts, timing, maps and rewards');
console.log('PASS global 10x-to-7.5x HP growth from start, original initial HP, no progress gating or cumulative scaling');
console.log(JSON.stringify(report,null,2));
