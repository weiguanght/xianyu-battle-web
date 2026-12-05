// Generated text bodies only; no real media, screenshots or network requests.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const context = {
  URL, Response, Request, Headers, setTimeout,
  self: {location: {href:'https://example.invalid/game/sw.js'}, addEventListener() {}},
  fetch: async () => {throw new Error('Unexpected network call');}
};
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.resolve(__dirname,'../sw.js'),'utf8'),context);
const partial = () => new Response('01234',{status:206,headers:{'Content-Range':'bytes 0-4/10'}});
(async () => {
  assert.equal(context.completeResponse(partial()).status,206,'partial bytes must never masquerade as a full asset');
  const full = context.completeResponse(new Response('0123456789',{status:206,headers:{'Content-Range':'bytes 0-9/10'}}));
  assert.equal(full.status,200);assert.equal(full.headers.get('Content-Range'),null);
  assert.equal(await full.text(),'0123456789');
  const requests=[];
  context.fetch=async (url,options)=>{
    requests.push({url,options});
    return requests.length===1 ? partial() : new Response('0123456789');
  };
  const result=await context.downloadComplete('https://example.invalid/game/audio.mp3');
  assert.equal(result.status,200);assert.equal(await result.text(),'0123456789');
  assert.equal(requests.length,2);
  assert(requests.every(r=>r.options.cache==='no-store'));
  assert(new URL(requests[1].url).searchParams.has('__offline_full'));
  context.fetch=async()=>partial();
  await assert.rejects(context.downloadComplete('https://example.invalid/game/audio.mp3'),/完整资源加载失败 \(206\)/);
  let attempts=0;
  context.fetch=async()=>{if(++attempts<3)throw new TypeError('Transient connection error');return new Response('complete');};
  assert.equal(await (await context.downloadComplete('https://example.invalid/game/static.txt')).text(),'complete');
  assert.equal(attempts,3);
  console.log('PASS complete downloads, safe full-range normalization, HTTP cache bypass and partial-range rejection');
})().catch(error=>{console.error(error);process.exitCode=1;});
