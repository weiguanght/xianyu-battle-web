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
assert.equal(city.balance.growthExponent, 0.8);
assert.deepEqual(clone(city.balance.startProgress),[0.25,0.15,0.7]);
const report = [];
for (let index = 0; index < B.LEVELS.length; index++) {
  const level = B.LEVELS[index], plan = city.balance.plans[index], flow = new BattleFlow();
  flow.start(index);
  assert.equal(flow.monstersTotal,plan.total);
  assert(Math.floor(100*(plan.startKills-1)/plan.total) < Math.round(plan.startProgress*100));
  assert(Math.floor(100*plan.startKills/plan.total) >= Math.round(plan.startProgress*100));
  const startStats = clone(flow.stats);
  const rawWaves = clone(level.waves);
  // Every health value, including later waves, stays original before the
  // EXACT kills-based checkpoint. Do not mistake 25% for wave 5 of 20.
  flow.monstersKilled = plan.startKills - 1;
  for (const wave of level.waves) {
    flow._spawnMonster(wave.monsterId,1,0,1,wave.hp);
    assert.equal(flow.monsters.at(-1).hp,wave.hp);
    assert.equal(flow.monsters.at(-1).maxHp,wave.hp);
  }
  let passed = 0;
  const checkpointIndex = level.waves.findIndex(wave => (passed += wave.count) > plan.total*plan.startProgress);
  const wounded = flow.monsters[checkpointIndex];
  const oldMax = wounded.maxHp;
  flow._damageMonster(wounded,Math.floor(oldMax*0.35),false);
  const oldHp = wounded.hp;
  assert.equal(wounded.maxHp,oldMax);
  flow._spawnMonster(1,1,0,1,1);
  const trigger = flow.monsters.at(-1), aliveBefore = flow.monsters.filter(m=>!m.dead).length;
  flow._damageMonster(trigger,1,false);
  assert.equal(flow.monstersKilled,plan.startKills);
  assert.equal(flow.__webHpBalanceActive,true);
  assert.equal(flow.monsters.filter(m=>!m.dead).length,aliveBefore-1,'balancing must not grant free kills');
  const nextMax = city.balance.enemyHp(index,wounded.id,oldMax);
  assert.equal(wounded.maxHp,nextMax);
  assert.equal(wounded.hp,Math.min(oldHp,Math.max(1,Math.ceil(nextMax*oldHp/oldMax))));
  assert(wounded.hp <= oldHp,'already wounded enemies must never be healed');
  assert.equal(flow.hp,B.HP_MAX,'base health and enemy attacks are not a difficulty knob');
  assert.deepEqual(clone(flow.stats),startStats,'player upgrades/damage must stay original');
  for (const [i,wave] of level.waves.entries()) {
    const expected = city.balance.enemyHp(index,wave.monsterId,wave.hp);
    assert.equal(flow.monsters[i].maxHp,expected);
    assert(Number.isInteger(expected) && expected > 0 && expected <= wave.hp);
    flow._spawnMonster(wave.monsterId,1,0,1,wave.hp);
    const enemy = flow.monsters.at(-1);
    assert.equal(enemy.hp,expected); assert.equal(enemy.maxHp,expected);
    const max = enemy.maxHp;
    flow._damageMonster(enemy,1,false);
    assert.equal(enemy.maxHp,max,'later damage must not repeatedly shrink health');
    assert.equal(enemy.hp,max-1);
  }
  assert.deepEqual(clone(level.waves),rawWaves,'never mutate the raw waves or compound tuning on replay');
  const last = level.waves.at(-1);
  report.push({level:index+1,startProgress:Math.round(plan.startProgress*100)+'%',startKills:plan.startKills,
    anchors:clone(plan.anchors),checkpointWave:checkpointIndex+1,checkpointHp:{before:oldMax,after:nextMax},
    finalWaveHp:{before:last.hp,after:city.balance.enemyHp(index,last.monsterId,last.hp)}});
  flow.start(index);
  assert.equal(flow.__webHpBalanceActive,false);
  assert.equal(flow.monstersKilled,0);
  flow._spawnMonster(last.monsterId,1,0,1,last.hp);
  assert.equal(flow.monsters.at(-1).maxHp,last.hp,'retry must restore protected early-game health');
  flow.monstersKilled = plan.startKills;
  flow._spawnMonster(last.monsterId,1,0,1,last.hp);
  assert.equal(flow.monsters.at(-1).maxHp,city.balance.enemyHp(index,last.monsterId,last.hp));
}
assert.deepEqual(clone(B.LEVELS),originalLevels,'counts, timing, enemies, maps and all reward boxes must remain original');
console.log('PASS exact 25%/15%/70% checkpoints, reduced HP growth, wounded-enemy ratios, no free kills/healing, original rewards/counts and non-compounding retries');
console.log(JSON.stringify(report,null,2));
