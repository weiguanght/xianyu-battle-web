/* Numeric orientation, pause ownership, modal and input tests. No media. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..'),deployed=fs.existsSync(path.join(root,'portrait.js'));
const source=fs.readFileSync(path.join(root,deployed?'portrait.js':'web-shell/portrait.js'),'utf8');
function fixture({width=390,height=844,lock,paused=false}={}) {
  const elements={},windowEvents={},documentEvents={};
  class Element {
    constructor(){this.open=false;this.events={};}
    addEventListener(name,fn){(this.events[name] ||= []).push(fn);}
    emit(name,event={}){return Promise.all((this.events[name]||[]).map(fn=>fn(event)));}
    showModal(){this.open=true;}
    close(){this.open=false;this.emit('close');}
  }
  const document={documentElement:{dataset:{}},activeElement:null,
    getElementById:id=>elements[id] ||= new Element(),addEventListener:(n,f)=>documentEvents[n]=f};
  const engine={paused,pauseCalls:0,resumeCalls:0,isPaused(){return this.paused;},pause(){this.pauseCalls++;this.paused=true;},resume(){this.resumeCalls++;this.paused=false;}};
  let cancels=0,refreshes=0;
  const state={menuUI:{requestRefresh(){refreshes++;}}};
  const orientation={type:'portrait-primary',addEventListener(){}};if(lock)orientation.lock=lock;
  const window={__offline:state,screen:{orientation},__platform:{cancelInput(){cancels++;}},addEventListener:(n,f)=>windowEvents[n]=f};
  const context={window,document,innerWidth:width,innerHeight:height,Promise};vm.runInNewContext(source,context);
  const portrait=state.portrait;portrait.attach({game:engine});
  return {context,window,document,portrait,engine,elements,windowEvents,documentEvents,cancels:()=>cancels,
    rotate(w,h){context.innerWidth=w;context.innerHeight=h;portrait.refresh();},refreshes:()=>refreshes};
}
(async()=>{
  const f=fixture();assert.equal(f.portrait.lockStatus,'unsupported');assert.equal(f.engine.paused,false);
  assert.equal(f.elements['portrait-lock-retry'].hidden,true);
  f.rotate(844,390);assert.equal(f.portrait.blocked,true);assert.equal(f.engine.paused,true);assert.equal(f.elements['portrait-guard'].open,true);
  assert.equal(f.elements.GameDiv.inert,true);assert.equal(f.cancels(),1);
  f.portrait.refresh();assert.equal(f.cancels(),1,'no repeated input cancellation or polling');
  f.elements['portrait-guard'].close();assert.equal(f.elements['portrait-guard'].open,true,'closing cannot bypass landscape guard');
  let prevented=false;await f.elements['portrait-guard'].emit('cancel',{preventDefault(){prevented=true;}});assert(prevented);
  f.engine.resume();assert.equal(f.engine.paused,true,'external resume cannot bypass portrait lease');
  f.rotate(390,844);assert.equal(f.engine.paused,false);assert.equal(f.elements['portrait-guard'].open,false);assert.equal(f.elements.GameDiv.inert,false);
  f.engine.pause();f.rotate(844,390);f.rotate(390,844);assert.equal(f.engine.paused,true,'retain prior user/settings pause');f.engine.resume();assert.equal(f.engine.paused,false);
  const previous=fixture({paused:true});previous.rotate(844,390);previous.rotate(390,844);assert(previous.engine.paused);
  const wrapper=f.engine.resume;f.portrait.attach({game:f.engine});assert.equal(f.engine.resume,wrapper,'attachment is idempotent');
  f.window.screen.orientation.type='portrait-secondary';f.portrait.refresh();assert(f.portrait.blocked);
  f.window.screen.orientation.type='portrait-primary';f.portrait.refresh();assert(!f.portrait.blocked);
  f.document.activeElement={tagName:'INPUT',type:'number'};f.rotate(390,280);assert(!f.portrait.blocked,'software keyboard is not a physical rotation');
  f.window.screen.orientation.type='landscape-primary';f.portrait.refresh();assert(f.portrait.blocked,'real rotation still blocks while editing');
  console.log('PASS portrait-only guard, upside-down rejection, Escape/close bypass protection, pause leases, external pause/resume, input cancellation and keyboard boundaries');
  const calls=[];const locked=fixture({lock:mode=>{calls.push(mode);return Promise.resolve();}});
  await locked.portrait.requestLock();assert.deepEqual(calls,['portrait-primary']);assert.equal(locked.portrait.lockStatus,'locked');
  const denied=fixture({lock:()=>Promise.reject(new Error('permission'))});assert.equal(await denied.portrait.requestLock(),false);assert.equal(denied.portrait.lockStatus,'denied');
  denied.rotate(844,390);assert(denied.engine.paused&&denied.elements['portrait-guard'].open);
  const thrown=fixture({lock:()=>{throw new Error('unsupported');}});assert.equal(await thrown.portrait.requestLock(),false);
  let fullscreenCalls=0;
  denied.document.documentElement.requestFullscreen=()=>{fullscreenCalls++;denied.document.fullscreenElement={};return Promise.resolve();};
  denied.window.screen.orientation.lock=mode=>{assert.equal(mode,'portrait-primary');assert(denied.document.fullscreenElement);return Promise.resolve();};
  await denied.elements['portrait-lock-retry'].emit('click');assert.equal(fullscreenCalls,1);assert.equal(denied.portrait.lockStatus,'locked');
  assert(denied.portrait.blocked&&denied.elements['portrait-guard'].open,'a fulfilled lock alone cannot allow a still-wide viewport');
  denied.rotate(390,844);assert(!denied.engine.paused);
  console.log('PASS native portrait-primary lock, promise/throw rejection, deduplication and fullscreen retry without falsely allowing landscape');
  const platformSource=fs.readFileSync(path.join(root,deployed?'platform.js':'web-shell/platform.js'),'utf8');
  const ce={},we={},de={},win={__offline:{portrait:{blocked:false}},addEventListener:(n,fn)=>(we[n] ||= []).push(fn)};
  const canvas={addEventListener:(n,fn)=>(ce[n] ||= []).push(fn)};
  let now=1000;
  vm.runInNewContext(platformSource,{window:win,document:{getElementById:()=>canvas,addEventListener:(n,f)=>de[n]=f},navigator:{language:'zh'},
    innerWidth:390,innerHeight:844,devicePixelRatio:2,Date:{now:()=>now}});
  const recorded=[];
  for(const name of ['TouchStart','TouchMove','TouchEnd','TouchCancel'])win.wx['on'+name](e=>recorded.push([name,Array.from(e.changedTouches,t=>t.identifier)]));
  const t={identifier:5,clientX:12,clientY:24};
  const dispatch=(name,touches,changedTouches)=>ce[name].forEach(fn=>fn({touches,changedTouches,cancelable:true,preventDefault(){}}));
  dispatch('touchstart',[t],[t]);win.__offline.portrait.blocked=true;win.__platform.cancelInput();
  dispatch('touchmove',[t],[t]);win.__offline.portrait.blocked=false;dispatch('touchmove',[t],[t]);dispatch('touchend',[],[t]);
  assert.deepEqual(recorded,[['TouchStart',[5]],['TouchCancel',[5]]]);
  dispatch('touchstart',[t],[t]);dispatch('touchend',[],[t]);assert.deepEqual(recorded.slice(-2),[['TouchStart',[5]],['TouchEnd',[5]]]);
  now=5000;we.mousedown.forEach(fn=>fn({button:0,target:canvas,clientX:10,clientY:20}));win.__platform.cancelInput();
  const size=recorded.length;we.mouseup.forEach(fn=>fn({button:0,target:canvas,clientX:10,clientY:20}));assert.equal(recorded.length,size);
  assert.equal(recorded.at(-1)[0],'TouchCancel');
  console.log('PASS real touch/mouse cancellation, no late drop after rotation, ignored old touch IDs and normal fresh input');
})().catch(e=>{console.error(e);process.exitCode=1;});
