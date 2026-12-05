/* Numeric/text profiling only: no screenshots, pixels, video or media analysis. */
const fs = require('node:fs');
const {chromium} = require(process.env.PLAYWRIGHT_PATH || 'playwright-core');
const base = process.env.GAME_URL || 'http://localhost:8765/';
(async () => {
  const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
  try {
    const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:Number(process.env.DPR||3),isMobile:true,hasTouch:true});
    await context.addInitScript(()=>{
      let seed=123456789;Math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
      const m=window.__perf={writes:0,writeMs:0,writeBytes:0,audioContexts:0,plays:0,longTasks:[],frames:[],measuring:false};
      const set=Storage.prototype.setItem;
      Storage.prototype.setItem=function(k,v){const t=performance.now();const r=set.call(this,k,v);m.writes++;m.writeMs+=performance.now()-t;m.writeBytes+=String(v).length;return r;};
      const Audio=window.Audio;
      window.Audio=new Proxy(Audio,{construct(target,args){m.audioContexts++;return Reflect.construct(target,args);}});
      const play=HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play=function(...args){m.plays++;return play.apply(this,args);};
      new PerformanceObserver(list=>{if(m.measuring)for(const e of list.getEntries())m.longTasks.push(e.duration);}).observe({type:'longtask',buffered:false});
      let last=0;
      const tick=t=>{if(m.measuring&&last)m.frames.push(t-last);last=t;requestAnimationFrame(tick);};requestAnimationFrame(tick);
    });
    const page=await context.newPage();
    page.on('pageerror',e=>console.log('RUNTIME',e.stack));
    const cdp=await context.newCDPSession(page);
    if(Number(process.env.CPU||1)>1)await cdp.send('Emulation.setCPUThrottlingRate',{rate:Number(process.env.CPU)});
    const started=Date.now();
    await page.goto(base);
    await page.waitForFunction(()=>window.__offline?.started&&window.gg?.Game?._isInit&&gg.Game.player?.bagMgr?.pendingGrids?.length===5&&gg.Game.player.bagMgr.pendingGrids.every(g=>g.bindColumn?.node?.activeInHierarchy),null,{timeout:120000});
    const loadMs=Date.now()-started;
    await page.waitForTimeout(800);
    const boot=await page.evaluate(()=>({writes:__perf.writes,writeMs:__perf.writeMs,writeBytes:__perf.writeBytes,audioContexts:__perf.audioContexts,audio:window.__audioStats&&{...__audioStats},requests:performance.getEntriesByType('resource').length,transfer:performance.getEntriesByType('resource').reduce((n,e)=>n+e.transferSize,0),canvas:[canvas.width,canvas.height],dpr:devicePixelRatio}));
    const urls=await page.evaluate(()=>performance.getEntriesByType('resource').map(e=>({url:e.name,ms:e.duration,bytes:e.transferSize,worker:e.workerStart>0})));
    console.log('BOOT',JSON.stringify({loadMs,...boot}));
    await page.mouse.click(10,800); // User gesture only, not a media read.
    await page.evaluate(()=>{
      const p=gg.Game.player;
      gg.Game.playerInjuryFreeDebug=true;gg.Game.aiInjuryFreeDebug=true;
      for(const [i,key]of ['2_0','3_0','4_0','2_1','4_1'].entries()){
        const col=p.bagMgr.pendingGrids[i].bindColumn;
        if(col)p.bagMgr.bagOps.placeColumnToGrid(col,p.bagMgr.gridMap.get(key),0);
      }
    });
    await page.waitForTimeout(Number(process.env.WARM_MS||12000));
    await cdp.send('Profiler.enable');await cdp.send('Profiler.setSamplingInterval',{interval:1000});await cdp.send('Profiler.start');
    await page.evaluate(()=>{
      const m=__perf;m.frames=[];m.longTasks=[];m.writes=0;m.writeMs=0;m.writeBytes=0;m.audioContexts=0;m.plays=0;m.measuring=true;
      const names=['__onLateUpdate','_sortSoldier','_sortDirtySoldier'];m.methods={};
      for(const name of names){const f=gg.Game[name];if(!f)continue;const c=m.methods[name]={count:0,ms:0};gg.Game[name]=function(...a){const t=performance.now();try{return f.apply(this,a);}finally{c.count++;c.ms+=performance.now()-t;}};}
    });
    await page.waitForTimeout(Number(process.env.MEASURE_MS||20000));
    const {profile}=await cdp.send('Profiler.stop');
    const report=await page.evaluate(()=>{
      __perf.measuring=false;const m=__perf,frames=m.frames.slice(2).sort((a,b)=>a-b);
      const q=p=>frames[Math.min(frames.length-1,Math.floor(frames.length*p))];
      const d=cc.director.root.device;
      return{frames:frames.length,meanFrameMs:frames.reduce((n,x)=>n+x,0)/frames.length,p50:q(.5),p95:q(.95),p99:q(.99),slow33:frames.filter(x=>x>33.5).length,slow50:frames.filter(x=>x>50).length,longTasks:m.longTasks,writes:m.writes,writeMs:m.writeMs,writeBytes:m.writeBytes,audioContexts:m.audioContexts,plays:m.plays,methods:m.methods,
        audio:window.__audioStats&&{...__audioStats},game:{state:gg.Game.Data._gameState,time:gg.Game.Data.curRoundTime,spawned:gg.Game.player.soldierMgr._spawnedSoldiers.size,enemy:gg.Game.aiPlayer.soldierMgr._spawnedSoldiers?.size},gfx:{draws:d.numDrawCalls,tris:d.numTris,instances:d.numInstances},canvas:[canvas.width,canvas.height]};
    });
    const nodes=new Map(profile.nodes.map(n=>[n.id,n]));const counts=new Map();
    for(const id of profile.samples||[]){const n=nodes.get(id);const k=JSON.stringify(n.callFrame);counts.set(k,(counts.get(k)||0)+1);}
    const hot=[...counts].sort((a,b)=>b[1]-a[1]).slice(0,25).map(([key,count])=>({...JSON.parse(key),samples:count}));
    console.log('COMBAT',JSON.stringify(report));console.log('HOT',JSON.stringify(hot));
    const output={base,loadMs,boot,report,hot,resources:urls,profile};
    if(process.env.PERF_OUT)fs.writeFileSync(process.env.PERF_OUT,JSON.stringify(output,null,2));
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
