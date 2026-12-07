/* Inspect deployable text/JSON only. No tokens, media or external requests. */
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = fs.existsSync(path.join(__dirname,'../precache.json'))
  ? path.resolve(__dirname,'..') : path.resolve(__dirname,'../web');
const textExtensions = new Set(['.js','.css','.html','.json','.webmanifest','.ccon']);
const identifiers = new RegExp('w' + 'x' + '[0-9a-fA-F]{16}');
const manifest = JSON.parse(fs.readFileSync(path.join(root,'precache.json'),'utf8'));
let checked = 0;
for (const name of [...manifest,'./precache.json','./sw.js']) {
  if (!textExtensions.has(path.extname(name))) continue;
  const text = fs.readFileSync(path.join(root,name),'utf8');
  assert(!identifiers.test(text),'unused WeChat AppID in deployed text: ' + name);checked++;
}
const tablePath = 'assets/config/import/40/40c5e151-0070-4f19-bd40-5fda63faabc0.18e07.json';
const data = JSON.parse(fs.readFileSync(path.join(root,tablePath),'utf8'));
const rows = data[5][0][2];assert.equal(Object.keys(rows).length,3);
for (const row of Object.values(rows)) {
  assert.equal(row.app.app_id,'offline-app');
  assert(row.condition.length && row.rewards.length,'retain original table structure and game data');
}
const context = {window:{}};
vm.runInNewContext(fs.readFileSync(path.join(root,'asset-pack.js'),'utf8'),context);
assert.deepEqual(JSON.parse(context.window.__assetJson[tablePath]),data,'packed and fallback configuration must match');
console.log(`PASS ${checked} published text files have no WeChat AppIDs; packed/fallback tables and game data preserved`);
