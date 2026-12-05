/* Numeric state only. No screenshots, image reads or rendered-pixel comparison. */
const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright-core');
(async()=>{
  const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})});
  try {
    const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:3});
    const errors=[];page.on('pageerror',e=>errors.push(e.stack));
    await page.goto(process.env.GAME_URL||'http://localhost:8765/');
    await page.waitForFunction(()=>window.gg?.Game?._isInit&&gg.Game.player?.bagMgr?.pendingGrids?.length===5,null,{timeout:90000});
    await page.evaluate(()=>{
      gg.Game.playerInjuryFreeDebug=true;gg.Game.aiInjuryFreeDebug=true;
      for(const [i,key]of ['2_0','3_0','4_0','2_1','4_1'].entries()) {
        const b=gg.Game.player.bagMgr;b.bagOps.placeColumnToGrid(b.pendingGrids[i].bindColumn,b.gridMap.get(key),0);
      }
    });
    await page.waitForFunction(()=>[...gg.Game.player.soldierMgr.allSoldier].some(s=>s.data.type===__offline.SoldierType.soldier),null,{timeout:30000});
    const result=await page.evaluate(()=>{
      const c=__offline.cc,modes=c.sp.AnimationCacheMode;
      const originals=[...gg.Game.player.soldierMgr.allSoldier,...gg.Game.aiPlayer.soldierMgr.allSoldier];
      const units=originals.filter(s=>s.data.type===__offline.SoldierType.soldier&&s._ani?.__webOriginalCacheMode!=null);
      const sk=units[0]._ani,data=sk.skeletonData,animation=sk._animationName,skin=sk._skinName;
      const make=mode=>{const node=new c.Node('cache-test');c.director.getScene().addChild(node);const s=node.addComponent(c.sp.Skeleton);s.setAnimationCacheMode(mode);s.skeletonData=data;s.setSkin(skin);s.setAnimation(0,animation,false);return s;};
      const cached=make(modes.PRIVATE_CACHE),live=make(modes.REALTIME);
      let completed=0;cached.setCompleteListener(()=>completed++);
      cached.updateAnimation(1/60);live.updateAnimation(1/60);
      cached._assembler.updateRenderData(cached);live._assembler.updateRenderData(live);
      const geometry=s=>({vertices:s.renderData.vertexCount,indices:s.renderData.indexCount,draws:s.drawList.length});
      const cacheGeometry=geometry(cached),liveGeometry=geometry(live);
      const noUnusedBones=cached._animCache.frames.every(f=>!f.boneInfos.length);
      for(let i=0;i<1200&&!completed;i++)cached.updateAnimation(1/60);
      cached._animCache.enableCacheAttachedInfo();cached._animCache.updateToFrame(0);
      const attachedBones=cached._animCache.frames[0].boneInfos.length;
      const unique=new Set(units.map(s=>s._ani._skeletonCache)).size===units.length;
      const allPrivate=units.every(s=>s._ani._cacheMode===modes.PRIVATE_CACHE);
      const heroUntouched=originals.filter(s=>s.data.type===__offline.SoldierType.hero).every(s=>s._ani.__webOriginalCacheMode==null);
      // Exercise the actual game's wrapped setSkin across previously cached
      // clips and a pooled-unit skin change, using names/state only.
      const extraAnimation=Object.keys(data.getAnimsEnum()).find(name=>Number.isNaN(Number(name))&&name!==animation&&!!sk.findAnimation(name));
      if(extraAnimation)sk.setAnimation(0,extraAnimation,true);
      const skins=Object.keys(data.getSkinsEnum()).filter(name=>Number.isNaN(Number(name))&&name!==skin&&name!=='default'&&name!=='<None>');
      const prior=sk._skinName,second=skins[0];
      if(second)sk.setSkin(second);
      const skinIsolated=Object.values(sk._skeletonInfo.animationsCache).every(cache=>cache._skeleton.skin?.name===(second||prior));
      const cachedClips=Object.keys(sk._skeletonInfo.animationsCache).length;
      sk.setSkin(prior);sk.setAnimation(0,animation,true);
      cached.node.destroy();live.node.destroy();
      return{units:units.length,unique,allPrivate,heroUntouched,cacheGeometry,liveGeometry,noUnusedBones,completed,attachedBones,skinIsolated,cachedClips};
    });
    assert(result.units>0);assert(result.unique&&result.allPrivate&&result.heroUntouched);
    assert.deepEqual(result.cacheGeometry,result.liveGeometry);
    assert(result.noUnusedBones);assert.equal(result.completed,1);assert(result.attachedBones>0);assert(result.skinIsolated);assert.deepEqual(errors,[]);
    assert(result.cachedClips>=2);
    console.log('PASS private, skin-isolated regular-unit caches; unchanged geometry counts, completion callbacks, optional bone attachments and original hero modes',JSON.stringify(result));
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
