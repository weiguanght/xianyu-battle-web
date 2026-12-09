/* Fixed portrait frame, forward/inverse projection and input cancellation. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..'),deployed=fs.existsSync(path.join(root,'portrait.js'));
const source=fs.readFileSync(path.join(root,deployed?'portrait.js':'web-shell/portrait.js'),'utf8');
function fixture({width=390,height=844,mobile=true,lock,paused=false}={}) {
  const css={},windowEvents={},documentEvents={};
  const document={documentElement:{style:{setProperty:(n,v)=>css[n]=v}},activeElement:null,addEventListener:(n,f)=>documentEvents[n]=f};
  const engine={paused,pause(){this.paused=true;},resume(){this.paused=false;},isPaused(){return this.paused;}};
  const pause=engine.pause,resume=engine.resume;
  let cancels=0,trashCancels=0,resizes=0;
  const state={menuUI:{requestRefresh(){}},trash:{cancelInput(){trashCancels++;}}};
  const orientation={type:'portrait-primary',angle:0,addEventListener(){}};if(lock)orientation.lock=lock;
  const window={__offline:state,screen:{orientation},matchMedia:()=>({matches:mobile}),__platform:{cancelInput(){cancels++;},resize(){resizes++;}},addEventListener:(n,f)=>windowEvents[n]=f};
  const context={window,document,navigator:{userAgent:mobile?'Mobile':'Desktop',maxTouchPoints:mobile?1:0},innerWidth:width,innerHeight:height,Promise};vm.runInNewContext(source,context);
  const portrait=state.portrait;portrait.attach({game:engine});
  return {context,window,document,portrait,engine,css,windowEvents,documentEvents,pause,resume,cancels:()=>cancels,trashCancels:()=>trashCancels,resizes:()=>resizes,
    rotate(w,h,angle=0,type='portrait-primary'){context.innerWidth=w;context.innerHeight=h;orientation.angle=angle;orientation.type=type;portrait.refresh();}};
}
const close=(a,b)=>assert(Math.abs(a-b)<1e-8,`${a} != ${b}`);
function roundtrip(f) {
  const frame=f.portrait.getFrame();
  for(const p of [{x:0,y:0},{x:frame.width,y:frame.height},{x:35,y:72},{x:frame.width/2,y:frame.height/2}]) {
    const client=f.portrait.toClient(p),local=f.portrait.toLocal(client);
    close(local.x,p.x);close(local.y,p.y);
    assert(client.x>=-1e-8&&client.x<=f.context.innerWidth+1e-8);
    assert(client.y>=-1e-8&&client.y<=f.context.innerHeight+1e-8);
  }
}
(async()=>{
  const f=fixture();assert.equal(f.portrait.lockStatus,'unsupported');assert.equal(f.engine.paused,false);
  assert.equal(f.portrait.blocked,undefined);assert.equal(f.engine.pause,f.pause);assert.equal(f.engine.resume,f.resume);
  assert.deepEqual(JSON.parse(JSON.stringify(f.portrait.getFrame())),{width:390,height:844,angle:0});roundtrip(f);
  f.rotate(844,390,90,'landscape-primary');assert.deepEqual(JSON.parse(JSON.stringify(f.portrait.getFrame())),{width:390,height:844,angle:-90});roundtrip(f);
  assert.equal(f.engine.paused,false);assert.equal(f.cancels(),1);assert.equal(f.trashCancels(),1);f.portrait.refresh();assert.equal(f.cancels(),1);
  const corner=f.portrait.toClient({x:0,y:0});close(corner.x,0);close(corner.y,390);
  f.rotate(844,390,270,'landscape-secondary');roundtrip(f);assert.equal(f.css['--portrait-angle'],'-270deg');
  f.rotate(390,844,180,'portrait-secondary');roundtrip(f);assert.equal(f.css['--portrait-angle'],'-180deg');
  f.engine.pause();f.rotate(844,390);f.rotate(390,844);assert(f.engine.paused,'rotation never changes a prior pause');f.engine.resume();assert(!f.engine.paused);
  const projected=f.portrait.project({x:1}, {worldToScreen:()=>({x:195,y:422})}, {width:780,height:1688});close(projected.x,97.5);close(projected.y,633);
  const keyboard=fixture();keyboard.document.activeElement={tagName:'INPUT',type:'number'};keyboard.rotate(390,280);assert.equal(keyboard.portrait.getFrame().angle,0);assert.equal(keyboard.portrait.getFrame().height,844);
  keyboard.rotate(844,390,90,'landscape-primary');assert.equal(keyboard.portrait.getFrame().angle,-90);
  const desktop=fixture({width:1440,height:900,mobile:false});assert.equal(desktop.portrait.getFrame().width,506.25);assert.equal(desktop.portrait.getFrame().height,900);assert.equal(desktop.portrait.getFrame().angle,0);roundtrip(desktop);
  const center=desktop.portrait.toClient({x:0,y:0});close(center.x,(1440-506.25)/2);close(center.y,0);
  console.log('PASS mobile portrait/landscape/secondary inverse transforms, fixed engine dimensions, desktop letterboxing, safe areas, keyboard and no pause/guard');
  const calls=[];let finish;
  const locked=fixture({lock:mode=>{calls.push(mode);return new Promise(resolve=>finish=resolve);}});
  const request=locked.portrait.requestLock();assert.equal(locked.portrait.requestLock(),request);finish();assert.equal(await request,true);assert.deepEqual(calls,['portrait-primary']);assert.equal(locked.portrait.lockStatus,'locked');
  const denied=fixture({lock:()=>Promise.reject(new Error('permission'))});assert.equal(await denied.portrait.requestLock(),false);assert.equal(denied.portrait.lockStatus,'denied');denied.rotate(844,390);assert(!denied.engine.paused);roundtrip(denied);
  const thrown=fixture({lock:()=>{throw new Error('unsupported');}});assert.equal(await thrown.portrait.requestLock(),false);
  await denied.documentEvents.touchend();await denied.documentEvents.fullscreenchange();
  assert(!source.includes('showModal')&&!source.includes('game.pause')&&!source.includes('game.resume'));
  const html=fs.readFileSync(path.join(root,deployed?'index.html':'web-shell/index.html'),'utf8');assert(html.includes('id="PortraitRoot"'));assert(!html.includes('portrait-guard'));
  console.log('PASS silent native portrait-primary requests, promise/throw rejection, deduplication and fullscreen/user-gesture retry');
  const platformSource=fs.readFileSync(path.join(root,deployed?'platform.js':'web-shell/platform.js'),'utf8');
  const ce={},we={},de={},win={__offline:{portrait:f.portrait},addEventListener:(n,fn)=>(we[n] ||= []).push(fn)};
  const canvas={addEventListener:(n,fn)=>(ce[n] ||= []).push(fn)};let now=1000;
  vm.runInNewContext(platformSource,{window:win,document:{getElementById:()=>canvas,addEventListener:(n,fn)=>de[n]=fn},navigator:{language:'zh'},innerWidth:844,innerHeight:390,devicePixelRatio:2,Date:{now:()=>now}});
  f.rotate(844,390,90,'landscape-primary');
  const info=win.wx.getSystemInfoSync();assert.equal(info.windowWidth,390);assert.equal(info.windowHeight,844);assert.equal(info.pixelRatio,2);
  const recorded=[];for(const name of ['TouchStart','TouchMove','TouchEnd','TouchCancel'])win.wx['on'+name](e=>recorded.push([name,Array.from(e.changedTouches,t=>({...t}))]));
  const p=f.portrait.toClient({x:12,y:24}),t={identifier:5,clientX:p.x,clientY:p.y};
  const dispatch=(name,touches,changedTouches)=>ce[name].forEach(fn=>fn({touches,changedTouches,cancelable:true,preventDefault(){}}));
  dispatch('touchstart',[t],[t]);close(recorded[0][1][0].clientX,12);close(recorded[0][1][0].clientY,24);win.__platform.cancelInput();dispatch('touchmove',[t],[t]);dispatch('touchend',[],[t]);
  assert.deepEqual(recorded.map(e=>e[0]),['TouchStart','TouchCancel']);dispatch('touchstart',[t],[t]);dispatch('touchend',[],[t]);assert.deepEqual(recorded.slice(-2).map(e=>e[0]),['TouchStart','TouchEnd']);
  now=5000;we.mousedown.forEach(fn=>fn({button:0,target:canvas,clientX:p.x,clientY:p.y}));close(recorded.at(-1)[1][0].x,12);win.__platform.cancelInput();const size=recorded.length;we.mouseup.forEach(fn=>fn({button:0,target:canvas,clientX:p.x,clientY:p.y}));assert.equal(recorded.length,size);assert.equal(recorded.at(-1)[0],'TouchCancel');
  let resize;win.wx.onWindowResize(e=>resize=e);win.__platform.resize();assert.equal(resize.windowWidth,390);assert.equal(resize.windowHeight,844);
  console.log('PASS logical system/resize dimensions, touch/mouse inverse mapping, ignored old touch IDs and no late drop after rotation');
})().catch(e=>{console.error(e);process.exitCode=1;});
