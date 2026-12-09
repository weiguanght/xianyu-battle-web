/* The shipped engine contains a compiled mini-game input backend. This local
 * adapter maps that backend to DOM APIs; it is not a WeChat SDK or login shim.
 */
(() => {
  const listeners = new Map();
  const counts = {};
  window.__platform = {counts, listeners};
  const emit = (type, value) => {counts[type] = (counts[type] || 0) + 1; for (const fn of listeners.get(type) || []) fn(value);};
  const frame = () => window.__offline?.portrait?.getFrame() || {width:innerWidth,height:innerHeight};
  const local = point => window.__offline?.portrait?.toLocal(point) || {x:point.clientX,y:point.clientY};
  const api = {
    getSystemInfoSync: () => ({
      platform: "android", system: "Browser", brand: "Browser", model: "Browser",
      language: navigator.language, SDKVersion: "3.0.0", version: "1.0.0",
      screenWidth: frame().width, screenHeight: frame().height,
      windowWidth: frame().width, windowHeight: frame().height,
      pixelRatio: devicePixelRatio, devicePixelRatio,
      safeArea: {left: 0, top: 0, right: frame().width, bottom: frame().height, width: frame().width, height: frame().height}
    }),
    createCanvas: () => document.createElement("canvas"),
    createImage: () => new Image(),
    getLaunchOptionsSync: () => ({query: {}, scene: 0}),
    getStorageSync: key => localStorage.getItem(key),
    setStorageSync: (key, value) => localStorage.setItem(key, value),
    removeStorageSync: key => localStorage.removeItem(key),
    getNetworkType: options => options.success?.({networkType: "wifi"}),
    setKeepScreenOn: () => {},
    startAccelerometer: () => {}, stopAccelerometer: () => {},
    createInnerAudioContext: () => {
      const audio = new Audio();
      const context = {
        get src() {return audio.src;}, set src(value) {audio.src = value;},
        get duration() {return audio.duration || 0;},
        get currentTime() {return audio.currentTime;}, set currentTime(value) {audio.currentTime = value;},
        get volume() {return audio.volume;}, set volume(value) {audio.volume = value;},
        get loop() {return audio.loop;}, set loop(value) {audio.loop = value;},
        play: () => audio.play().catch(() => {}), pause: () => audio.pause(),
        stop: () => {audio.pause(); audio.currentTime = 0;}, destroy: () => {audio.pause(); audio.src = '';},
        seek: time => {audio.currentTime = time;},
        get paused() {return audio.paused;}
      };
      for (const [name, event] of Object.entries({Canplay: 'canplay', Ended: 'ended', Error: 'error',
        Play: 'play', Pause: 'pause', Stop: 'stop', Seeked: 'seeked', TimeUpdate: 'timeupdate'})) {
        context['on' + name] = fn => audio.addEventListener(event, fn);
        context['off' + name] = fn => audio.removeEventListener(event, fn);
      }
      return context;
    },
    createWebAudioContext: () => new (window.AudioContext || window.webkitAudioContext)(),
    loadFont: () => "sans-serif"
  };
  for (const type of ['TouchStart','TouchMove','TouchEnd','TouchCancel','MouseDown','MouseMove','MouseUp','Wheel','KeyDown','KeyUp','Show','Hide','WindowResize','DeviceOrientationChange','AccelerometerChange']) {
    api['on' + type] = fn => {if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn);};
    api['off' + type] = fn => {if (fn) listeners.get(type)?.delete(fn); else listeners.delete(type);};
  }
  const canvas = document.getElementById('GameCanvas');
  window.canvas = canvas;
  const activeTouches = new Map(), ignoredTouches = new Set();
  for (const [event, type] of [['touchstart','TouchStart'],['touchmove','TouchMove'],['touchend','TouchEnd'],['touchcancel','TouchCancel']]) {
    canvas.addEventListener(event, e => {
      if (e.cancelable) e.preventDefault();
      const touch = t => {const p = local(t); return {identifier:t.identifier,clientX:p.x,clientY:p.y,x:p.x,y:p.y};};
      const allChanged = Array.from(e.changedTouches, touch);
      if (type === 'TouchStart') for (const t of allChanged) ignoredTouches.delete(t.identifier);
      const changedTouches = allChanged.filter(t => !ignoredTouches.has(t.identifier));
      const touches = Array.from(e.touches, touch).filter(t => !ignoredTouches.has(t.identifier));
      activeTouches.clear(); for (const t of touches) activeTouches.set(t.identifier,t);
      if (type === 'TouchEnd' || type === 'TouchCancel') for (const t of allChanged) ignoredTouches.delete(t.identifier);
      if (changedTouches.length) emit(type, {touches,changedTouches});
    }, {passive: false});
  }
  for (const [event, type] of [['mousedown','MouseDown'],['mousemove','MouseMove'],['mouseup','MouseUp'],['wheel','Wheel']]) {
    canvas.addEventListener(event, e => {
      const p = local(e);
      emit(type, {x: p.x, y: p.y, button: e.button, deltaX: e.deltaX || 0, deltaY: e.deltaY || 0});
    });
  }
  // The compiled engine enables touch rather than mouse on its Android backend.
  // Translate real mouse presses to touch events; synthetic post-touch mouse
  // events are ignored to avoid double activation on mobile.
  let mousePressed = false, lastRealTouch = 0, lastMouseTouch;
  window.__platform.cancelInput = () => {
    if (activeTouches.size) {
      const changedTouches = [...activeTouches.values()];
      for (const t of changedTouches) ignoredTouches.add(t.identifier);
      activeTouches.clear(); emit('TouchCancel',{touches:[],changedTouches});
    }
    if (mousePressed) {
      mousePressed = false;
      emit('TouchCancel',{touches:[],changedTouches:[lastMouseTouch]});
    }
  };
  canvas.addEventListener('touchstart', () => {lastRealTouch = Date.now();}, {passive:true});
  for (const [event,type] of [['mousedown','TouchStart'],['mousemove','TouchMove'],['mouseup','TouchEnd']]) {
    window.addEventListener(event, e => {
      if (Date.now()-lastRealTouch < 800 || e.button > 0) return;
      if (event === 'mousedown') {if (e.target !== canvas) return; mousePressed = true;}
      else if (!mousePressed) return;
      const p = local(e);
      const touch = {identifier:1,clientX:p.x,clientY:p.y,x:p.x,y:p.y};
      lastMouseTouch = touch;
      emit(type,{touches:event==='mouseup'?[]:[touch],changedTouches:[touch]});
      if(event==='mouseup') mousePressed = false;
    });
  }
  for (const [event, type] of [['keydown','KeyDown'],['keyup','KeyUp']]) window.addEventListener(event, e => {
    emit(type, {keyCode: e.keyCode, key: e.key, code: e.code});
  });
  window.__platform.resize = () => emit('WindowResize', {windowWidth:frame().width,windowHeight:frame().height});
  window.addEventListener('resize', () => {if (!window.__offline?.portrait) window.__platform.resize();});
  document.addEventListener('visibilitychange', () => emit(document.hidden ? 'Hide' : 'Show', {}));
  window.wx = api;
  window.GameGlobal = window;
  window.WXWebAssembly = {
    instantiate: async (source, imports) => WebAssembly.instantiate(typeof source === 'string' ? await (await fetch(source)).arrayBuffer() : source, imports)
  };
  window.CCWebAssembly = window.WXWebAssembly;
  window.fsUtils = {readArrayBuffer: (path, callback) => fetch(path).then(r => {
    if (!r.ok) throw new Error('Missing local file: ' + path);
    return r.arrayBuffer();
  }).then(data => callback(null, data), error => callback(error))};
})();
