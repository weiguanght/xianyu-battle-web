/* Browser audio transport for the original minigame engine. Decode each local
 * URL once, share one AudioContext, and use cheap BufferSources for overlapping
 * effects. No media is inspected, recorded or exported by this adapter. */
(() => {
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return; // platform.js retains its HTMLAudio fallback.
  const buffers = new Map(), voices = new Set();
  const stats = window.__audioStats = {decodes: 0, hits: 0, plays: 0, bytes: 0, voices: 0};
  let shared;
  const context = () => shared ||= new AudioContext();
  function resume() {
    if (shared?.state === 'suspended' && !document.hidden) shared.resume().catch(() => {});
  }
  for (const event of ['pointerdown', 'touchstart', 'keydown']) addEventListener(event, resume, {capture: true, passive: true});
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) shared?.suspend().catch(() => {}); else resume();
  });
  function load(url) {
    let entry = buffers.get(url);
    if (entry) {buffers.delete(url); buffers.set(url, entry); stats.hits++; return entry.promise;}
    entry = {bytes: 0};
    entry.promise = fetch(url).then(r => {
      if (!r.ok) throw new Error('本地音频加载失败：' + url);
      return r.arrayBuffer();
    }).then(bytes => context().decodeAudioData(bytes)).then(buffer => {
      stats.decodes++;
      entry.bytes = buffer.length * buffer.numberOfChannels * 4;
      stats.bytes += entry.bytes;
      // Bound the reusable decoded cache; live voices keep their own references.
      for (const [key, old] of buffers) {
        if (stats.bytes <= 32 * 1024 * 1024) break;
        if (key !== url && old.bytes) {buffers.delete(key); stats.bytes -= old.bytes;}
      }
      return buffer;
    }).catch(error => {buffers.delete(url); throw error;});
    buffers.set(url, entry);
    return entry.promise;
  }
  function create() {
    const events = new Map();
    let url = '', buffer, pending, source, gain, offset = 0, started = 0;
    let volume = 1, loop = false, playing = false, destroyed = false, generation = 0;
    function emit(event, value) {for (const fn of events.get(event) || []) fn(value);}
    function detach() {
      if (source) {source.onended = null; try {source.stop();} catch {} source.disconnect(); source = null;}
      gain?.disconnect(); gain = null; voices.delete(api); stats.voices = voices.size;
    }
    function time() {
      const t = offset + (playing ? context().currentTime - started : 0);
      return buffer?.duration ? (loop ? t % buffer.duration : Math.min(t, buffer.duration)) : t;
    }
    function start() {
      if (!buffer || destroyed || !playing) return;
      detach();
      // Keep music, while bounding concurrent effects on low-end browsers.
      while (voices.size >= 24) {
        const victim = [...voices].find(v => !v.loop);
        if (!victim) break;
        victim.stop();
      }
      const c = context();
      gain = c.createGain(); gain.gain.value = volume; gain.connect(c.destination);
      source = c.createBufferSource(); source.buffer = buffer; source.loop = loop; source.connect(gain);
      offset = buffer.duration ? offset % buffer.duration : 0; started = c.currentTime;
      source.onended = () => {
        if (!playing) return;
        playing = false; offset = 0; detach(); emit('Ended');
      };
      source.start(0, offset); voices.add(api); stats.voices = voices.size; stats.plays++; resume();
    }
    const api = {
      __browserAudio: true,
      get src() {return url;},
      set src(value) {
        const next = value ? new URL(value, location.href).href : '';
        if (next === url && pending) {pending.then(() => {if (!destroyed) emit('Canplay');}, () => {}); return;}
        generation++; detach(); playing = false; offset = 0; buffer = null; url = next;
        const token = generation;
        pending = next ? load(next) : Promise.resolve(null);
        pending.then(value => {
          if (destroyed || token !== generation) return;
          buffer = value; emit('Canplay'); if (playing) start();
        }, error => {if (!destroyed && token === generation) {playing = false; emit('Error', error);}});
      },
      get duration() {return buffer?.duration || 0;},
      get currentTime() {return time();}, set currentTime(t) {api.seek(t);},
      get volume() {return volume;}, set volume(v) {volume = Math.max(0, Math.min(1, Number(v) || 0)); if (gain) gain.gain.value = volume;},
      get loop() {return loop;}, set loop(v) {loop = !!v; if (source) source.loop = loop;},
      get paused() {return !playing;},
      play() {if (destroyed) return; if (!playing) {playing = true; if (buffer) start();} queueMicrotask(() => {if (!destroyed) emit('Play');});},
      pause() {if (destroyed) return; offset = time(); playing = false; detach(); emit('Pause');},
      stop() {if (destroyed) return; playing = false; offset = 0; detach(); emit('Stop');},
      seek(t) {offset = Math.max(0, Math.min(api.duration || Infinity, Number(t) || 0)); if (playing) start(); emit('Seeked');},
      destroy() {destroyed = true; generation++; playing = false; detach(); buffer = null; pending = null; events.clear();}
    };
    for (const name of ['Canplay', 'Ended', 'Error', 'Play', 'Pause', 'Stop', 'Seeked', 'TimeUpdate']) {
      api['on' + name] = fn => {if (!events.has(name)) events.set(name, new Set()); events.get(name).add(fn);};
      api['off' + name] = fn => {if (fn) events.get(name)?.delete(fn); else events.delete(name);};
    }
    return api;
  }
  wx.createInnerAudioContext = create;
})();
