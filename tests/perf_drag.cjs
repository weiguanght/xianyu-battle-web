/* Frame timings during real touch dragging; no screenshots or canvas readback. */
const fs = require('node:fs');
const {chromium} = require(process.env.PLAYWRIGHT_PATH || 'playwright-core');
(async () => {
  const browser = await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
  try {
    const context = await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:3,isMobile:true,hasTouch:true});
    await context.addInitScript(() => {
      let seed=123456789;Math.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
      window.__dragFrames=[];window.__dragMeasuring=false;let last=0;
      const tick=t=>{if(__dragMeasuring&&last)__dragFrames.push(t-last);last=t;requestAnimationFrame(tick);};requestAnimationFrame(tick);
    });
    const page=await context.newPage();page.on('pageerror',e=>console.log('RUNTIME',e.stack));
    if(process.env.LIVE_SPINE)await page.route('**/offline.js',async route=>{
      const response=await route.fetch();
      await route.fulfill({response,body:(await response.text()).replace("if (name === 'SoldierBase.ts' && p.resetData)","if (false && name === 'SoldierBase.ts' && p.resetData)")});
    });
    const cdp=await context.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate',{rate:Number(process.env.CPU||4)});
    await page.goto(process.env.GAME_URL || 'http://localhost:8765/');
    await page.waitForFunction(()=>window.__offline?.started&&window.gg?.Game?._isInit&&gg.Game.player?.bagMgr?.pendingGrids?.length===5&&gg.Game.player.bagMgr.pendingGrids.every(g=>g.bindColumn?.node?.activeInHierarchy),null,{timeout:120000});
    await page.waitForTimeout(1200);
    const positions=await page.evaluate(()=>{
      const bag=gg.Game.player.bagMgr,from=bag.pendingGrids[0].bindColumn.node,to=bag.gridMap.get('2_0').node;
      const camera=cc.director.getScene().getChildByName('mainGame').getChildByName('cameraRoot').getChildByName('Camera').getComponent(cc.Camera);
      const project=n=>{const p=camera.worldToScreen(n.worldPosition);return{x:p.x/devicePixelRatio,y:innerHeight-p.y/devicePixelRatio};};
      return{from:project(from),to:project(to),value:bag.pendingGrids[0].bindColumn.data.value};
    });
    await page.evaluate(()=>{__dragFrames=[];__dragMeasuring=true;});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[positions.from]});
    for(let i=0;i<100;i++) {
      const fraction=(i%40)/39,t=fraction<.5?fraction*2:2-fraction*2;
      await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:positions.from.x+(positions.to.x-positions.from.x)*t,y:positions.from.y+(positions.to.y-positions.from.y)*t}]});
      await page.waitForTimeout(16);
    }
    await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[positions.to]});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await page.waitForTimeout(300);
    const report=await page.evaluate(()=>{
      __dragMeasuring=false;const f=__dragFrames.slice(2).sort((a,b)=>a-b),q=p=>f[Math.floor(f.length*p)];
      return{frames:f.length,meanFrameMs:f.reduce((s,x)=>s+x,0)/f.length,p95:q(.95),p99:q(.99),slow33:f.filter(x=>x>33.5).length,slow50:f.filter(x=>x>50).length,placed:gg.Game.player.bagMgr.gridMap.get('2_0').bindColumn?.data.value,canvas:[canvas.width,canvas.height],audio:window.__audioStats&&{...__audioStats},soldiers:[gg.Game.player.soldierMgr._spawnedSoldiers.size,gg.Game.aiPlayer.soldierMgr._spawnedSoldiers.size]};
    });
    if(report.placed!==positions.value)throw new Error('Touch drag did not deploy the original card');
    console.log('DRAG',JSON.stringify(report));
    if(process.env.PERF_OUT)fs.writeFileSync(process.env.PERF_OUT,JSON.stringify(report,null,2));
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
