/* Local save management and optional complete offline cache. */
(() => {
  const dialog = document.getElementById('settings');
  const status = document.getElementById('cache-status');
  const cacheButton = document.getElementById('cache-offline');
  const ownsKey = key => key.startsWith('offline:model:') || ['isNewUser','loadHome'].includes(key);
  let replacingSave = false;
  function notify(text) {status.textContent = text;}
  function saveNow() {
    if (replacingSave || !window.gg?.App?.Account?.isInit) return;
    window.gg?.Value?.saveValueType?.();
    for (const model of [window.rd?.GameDataModel, window.gg?.App?.Account, window.gg?.Storage?.SubGameData]) if (model?.isInit) model.Save();
    window.__offline.flushSaves?.();
  }
  function open() {
    window.__offline.cc?.game.pause();
    dialog.showModal();
  }
  function close() {dialog.close();}
  document.getElementById('settings-toggle').onclick = open;
  document.getElementById('close-settings').onclick = close;
  dialog.addEventListener('close', () => window.__offline.cc?.game.resume());
  document.getElementById('export-save').onclick = () => {
    saveNow();
    const entries = {};
    try {
      for (const key of Object.keys(localStorage)) if (ownsKey(key)) entries[key] = localStorage.getItem(key);
      const url = URL.createObjectURL(new Blob([JSON.stringify({game: 'xianyu-offline', version: 1, entries}, null, 2)], {type: 'application/json'}));
      const a = document.createElement('a');a.href = url;a.download = '咸鱼要战斗-单机存档.json';a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      notify('存档已导出，请妥善保存。');
    } catch (error) {notify('无法导出存档：' + error.message);}
  };
  document.getElementById('import-save').onchange = async event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error('存档文件过大');
      const save = JSON.parse(await file.text());
      if (save.game !== 'xianyu-offline' || save.version !== 1 || !save.entries || typeof save.entries !== 'object' || Array.isArray(save.entries)) throw new Error('不是本游戏的单机存档');
      const entries = Object.entries(save.entries);
      if (entries.length > 100 || !entries.length) throw new Error('存档内容无效');
      for (const [key, value] of entries) {
        if (!ownsKey(key) || typeof value !== 'string') throw new Error('存档包含无效字段');
        if (key.startsWith('offline:model:')) {
          const model = JSON.parse(value);
          if (!model || typeof model !== 'object' || Array.isArray(model)) throw new Error('存档数据格式错误');
        }
      }
      if (!confirm('导入将覆盖本机进度，是否继续？建议先导出当前存档。')) return;
      // The outgoing page must not overwrite the imported data on pagehide.
      replacingSave = true;
      window.__offline.suspendSave = true;
      window.__offline.cc?.game.pause();
      const before = Object.fromEntries(Object.keys(localStorage).filter(ownsKey).map(k => [k, localStorage.getItem(k)]));
      try {
        for (const key of Object.keys(localStorage)) if (ownsKey(key)) localStorage.removeItem(key);
        for (const [key,value] of entries) localStorage.setItem(key,value);
      } catch (error) {
        for (const key of Object.keys(localStorage)) if (ownsKey(key)) localStorage.removeItem(key);
        for (const [key,value] of Object.entries(before)) localStorage.setItem(key,value);
        replacingSave = false;
        window.__offline.suspendSave = false;
        throw error;
      }
      location.reload();
    } catch (error) {notify('导入失败：' + error.message);}
  };
  document.getElementById('reset-save').onclick = () => {
    if (!confirm('确定清空本机全部游戏进度？此操作不可撤销。')) return;
    replacingSave = true;
    window.__offline.suspendSave = true;
    window.__offline.cc?.game.pause();
    try {for (const key of Object.keys(localStorage)) if (ownsKey(key)) localStorage.removeItem(key); location.reload();}
    catch (error) {replacingSave = false;window.__offline.suspendSave = false;notify('清空失败：' + error.message);}
  };
  addEventListener('pagehide', saveNow);
  document.addEventListener('visibilitychange', () => {if (document.hidden) saveNow();});
  let registration;
  async function worker() {
    // Register again on visits to actually check for new builds, not just obtain
    // the old registration. Never auto-reload an ongoing battle.
    registration ||= await navigator.serviceWorker.register('./sw.js', {updateViaCache: 'none'});
    await navigator.serviceWorker.ready;
    return registration.active;
  }
  const hadController = !!navigator.serviceWorker?.controller;
  navigator.serviceWorker?.addEventListener('controllerchange', () => {
    if (!hadController) return;
    const button = document.getElementById('update-game');
    button.hidden = false;button.onclick = () => {saveNow();location.reload();};
  });
  cacheButton.onclick = async () => {
    if (!('serviceWorker' in navigator) || !isSecureContext) return notify('断网缓存需要 HTTPS 或 localhost。普通 HTTP 仍可通过静态服务器游玩。');
    cacheButton.disabled = true;
    notify('正在缓存全部本地资源，请保持页面打开…');
    try {
      const sw = await worker();
      const channel = new MessageChannel();
      channel.port1.onmessage = event => {
        const data = event.data;
        if (data.error) {notify('缓存未完成：' + data.error);cacheButton.disabled = false;}
        else if (data.done) {notify('资源已全部缓存，可以断网游玩。');cacheButton.disabled = false;window.__offline.cacheReady = true;}
        else notify(`正在缓存资源 ${data.current}/${data.total}…`);
      };
      sw.postMessage({type: 'CACHE_ALL'}, [channel.port2]);
    } catch (error) {notify('缓存失败：' + error.message);cacheButton.disabled = false;}
  };
  if ('serviceWorker' in navigator && isSecureContext) worker().then(async sw => {
    const channel = new MessageChannel();
    channel.port1.onmessage = event => {
      if (event.data.ready) {notify('资源已全部缓存，可以断网游玩。');window.__offline.cacheReady = true;}
    };
    sw.postMessage({type: 'STATUS'}, [channel.port2]);
  }).catch(error => notify('缓存暂不可用：' + error.message));
})();

/* Request fullscreen inside the first real touch-end gesture. Never await boot
 * first, intercept gameplay input, change DPR, or force re-entry after exit. */
(() => {
  const canvas = document.getElementById('GameCanvas');
  const button = document.getElementById('fullscreen-toggle');
  const status = document.getElementById('fullscreen-status');
  const root = document.documentElement;
  if (!canvas || !button || !status) return;
  let autoAttempted = false;
  const active = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  function requestMethod() {
    if (typeof root.requestFullscreen === 'function' && document.fullscreenEnabled !== false) return root.requestFullscreen;
    const method = root.webkitRequestFullscreen || root.webkitRequestFullScreen;
    return typeof method === 'function' && document.webkitFullscreenEnabled !== false ? method : null;
  }
  function update() {
    const enabled = active(), supported = !!requestMethod();
    button.disabled = !enabled && !supported;
    button.textContent = enabled ? '退出全屏' : '进入全屏';
    status.textContent = enabled ? '已进入全屏，分辨率保持不变。'
      : !supported ? '当前浏览器不支持网页全屏，游戏仍可正常游玩。'
      : autoAttempted ? '可点击上方按钮再次进入全屏。' : '首次触摸并松开游戏区域后尝试全屏。';
  }
  function failed() {
    update();
    if (requestMethod()) status.textContent = '浏览器未允许全屏，可点击上方按钮重试；不影响游戏。';
  }
  function enter() {
    const method = requestMethod();
    if (!method || active()) {update(); return;}
    try {
      // Fullscreen the whole page, not just the canvas, so settings/loading and
      // save controls remain available. Legacy WebKit takes no options object.
      const result = method === root.requestFullscreen
        ? method.call(root, {navigationUI:'hide'}) : method.call(root);
      Promise.resolve(result).then(update, failed);
    } catch {failed();}
  }
  function stopAuto() {
    autoAttempted = true;
    canvas.removeEventListener('touchend', firstTouch);
  }
  function firstTouch(event) {
    if (!event.isTrusted || event.touches?.length) return;
    stopAuto();
    enter();
  }
  button.onclick = () => {
    stopAuto();
    // Close the modal before changing the fullscreen top layer. The existing
    // settings close handler resumes the game, without consuming this gesture.
    const dialog = document.getElementById('settings');
    if (dialog?.open) dialog.close();
    if (!active()) {enter(); return;}
    const exit = document.exitFullscreen || document.webkitExitFullscreen || document.webkitCancelFullScreen;
    try {
      if (typeof exit !== 'function') {status.textContent = '请通过浏览器返回操作退出全屏。'; return;}
      Promise.resolve(exit.call(document)).then(update, failed);
    } catch {failed();}
  };
  document.addEventListener('fullscreenchange', update);
  document.addEventListener('webkitfullscreenchange', update);
  // The game's native touch-end listener was registered earlier in platform.js;
  // let it finish first. Passive + no preventDefault keeps dragging unchanged.
  if (requestMethod()) canvas.addEventListener('touchend', firstTouch, {passive:true});
  update();
})();
