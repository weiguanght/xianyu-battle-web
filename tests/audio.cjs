/* Deterministic audio API tests with synthetic buffers. No actual media loads. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const runtime = path.join(__dirname, '../audio.js');
const source = process.env.AUDIO_JS || (fs.existsSync(runtime) ? runtime : path.join(__dirname, '../web-shell/audio.js'));
const tick = () => new Promise(resolve => setImmediate(resolve));
(async () => {
  let fetches = 0, contexts = 0;
  const domEvents = new Map();
  class Context {
    constructor() {contexts++; this.state = 'suspended'; this.currentTime = 0; this.destination = {};}
    decodeAudioData() {return Promise.resolve({duration: 10, length: 100, numberOfChannels: 1});}
    createGain() {return {gain: {value: 1}, connect() {}, disconnect() {}};}
    createBufferSource() {return {start() {}, stop() {}, connect() {}, disconnect() {}};}
    resume() {this.state = 'running'; return Promise.resolve();}
    suspend() {this.state = 'suspended'; return Promise.resolve();}
  }
  const window = {AudioContext: Context};
  const wx = {};
  vm.runInNewContext(fs.readFileSync(source, 'utf8'), {
    window, wx, URL, location: {href: 'https://example.test/game/'}, queueMicrotask,
    addEventListener: (key, fn) => domEvents.set(key, fn),
    document: {hidden: false, addEventListener() {}},
    fetch: async url => {fetches++; return {ok: !url.endsWith('missing'), arrayBuffer: async () => new ArrayBuffer(8)};}
  });
  const first = wx.createInnerAudioContext(), second = wx.createInnerAudioContext();
  let ready = 0, played = 0, paused = 0, stopped = 0, seeked = 0;
  first.onCanplay(() => ready++); second.onCanplay(() => ready++);
  first.onPlay(() => played++); first.onPause(() => paused++);
  first.onStop(() => stopped++); first.onSeeked(() => seeked++);
  first.src = second.src = 'synthetic';
  await tick();
  assert.equal(ready, 2); assert.equal(fetches, 1); assert.equal(contexts, 1);
  assert.equal(first.duration, 10);
  first.volume = 0.3; first.loop = true; first.play(); second.play(); await tick();
  assert.equal(first.paused, false); assert.equal(played, 1); assert.equal(window.__audioStats.voices, 2);
  first.pause(); assert.equal(paused, 1); assert.equal(first.paused, true);
  first.seek(3); assert.equal(seeked, 1); assert.equal(first.currentTime, 3);
  first.play(); await tick(); first.stop(); assert.equal(stopped, 1); assert.equal(first.currentTime, 0);
  second.destroy(); assert.equal(window.__audioStats.voices, 0);
  const removed = () => {throw new Error('removed callback');};
  first.onPlay(removed); first.offPlay(removed); first.play(); await tick(); first.destroy();
  for (let i = 0; i < 100; i++) {const audio = wx.createInnerAudioContext(); audio.src = 'synthetic'; await tick(); audio.play();}
  await tick(); assert.equal(fetches, 1); assert.equal(window.__audioStats.decodes, 1);
  assert.equal(window.__audioStats.voices, 24);
  const music = wx.createInnerAudioContext(); music.src = 'synthetic'; await tick(); music.loop = true; music.play();
  for (let i = 0; i < 30; i++) {const audio = wx.createInnerAudioContext(); audio.src = 'synthetic'; await tick(); audio.play();}
  assert.equal(music.paused, false); assert.equal(window.__audioStats.voices, 24);
  const error = wx.createInnerAudioContext(); let errors = 0; error.onError(() => errors++); error.src = 'missing'; await tick(); assert.equal(errors, 1);
  const destroyed = wx.createInnerAudioContext(); destroyed.onCanplay(() => {throw new Error('destroyed callback');}); destroyed.src = 'synthetic'; destroyed.destroy(); await tick();
  console.log('PASS one shared context/decode, overlapping effects, events, seek/pause/stop, voice limit, preserved music, load errors and destroy');
})().catch(error => {console.error(error); process.exitCode = 1;});
