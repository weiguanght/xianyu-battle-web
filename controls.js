/* Local save management and optional complete offline cache. */
(() => {
  const dialog = document.getElementById('settings');
  const status = document.getElementById('cache-status');
  const cacheButton = document.getElementById('cache-offline');
  const ownsKey = key => key.startsWith('offline:model:') || ['isNewUser','loadHome'].includes(key);
  let replacingSave = false;
  let wasPaused = false;
  function notify(text) {status.textContent = text;}
  function saveNow() {
    if (replacingSave || !window.gg?.App?.Account?.isInit) return;
    window.gg?.Value?.saveValueType?.();
    for (const model of [window.rd?.GameDataModel, window.gg?.App?.Account, window.gg?.Storage?.SubGameData]) if (model?.isInit) model.Save();
    window.__offline.flushSaves?.();
  }
  function open() {
    if (dialog.open) return;
    window.__offline.cheats?.refreshSettings();
    window.__offline.trash?.refreshSettings();
    wasPaused = window.__offline.cc?.game.isPaused() ?? false;
    if (!wasPaused) window.__offline.cc?.game.pause();
    dialog.showModal();
    window.__offline.menuUI?.refresh();
  }
  function close() {dialog.close();}
  document.getElementById('settings-toggle').onclick = open;
  document.getElementById('close-settings').onclick = close;
  dialog.addEventListener('close', () => {
    if (!dialog.open && !wasPaused) window.__offline.cc?.game.resume();
    window.__offline.menuUI?.requestRefresh();
  });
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

/* Native fullscreen where supported; iOS Home Screen web apps use standalone
 * mode instead. Never intercept gameplay input or change DPR. */
(() => {
  const canvas = document.getElementById('GameCanvas');
  const button = document.getElementById('fullscreen-toggle');
  const status = document.getElementById('fullscreen-status');
  const installHelp = document.getElementById('ios-install-help');
  const installLink = document.getElementById('fullscreen-install');
  const launchInfo = document.getElementById('launch-info');
  const root = document.documentElement;
  if (!canvas || !button || !status) return;
  let autoAttempted = false;
  let failureMessage = '';
  const ios = /iPad|iPhone|iPod/i.test(navigator.userAgent)
    || (/Mac/i.test(navigator.platform || navigator.userAgent) && navigator.maxTouchPoints > 1)
    || typeof navigator.standalone === 'boolean';
  const standaloneMedia = window.matchMedia('(display-mode: standalone)');
  const active = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  const standalone = () => navigator.standalone === true || standaloneMedia.matches
    || (!active() && window.matchMedia('(display-mode: fullscreen)').matches);
  function requestMethod() {
    if (typeof root.requestFullscreen === 'function' && document.fullscreenEnabled !== false) return root.requestFullscreen;
    const method = root.webkitRequestFullscreen || root.webkitRequestFullScreen;
    return typeof method === 'function' && document.webkitFullscreenEnabled !== false ? method : null;
  }
  function update() {
    const enabled = active(), installed = standalone(), supported = !!requestMethod();
    button.disabled = !enabled && (installed || !supported);
    button.textContent = enabled ? '退出全屏' : installed ? '已在主屏幕模式'
      : !supported && ios ? '请添加到主屏幕' : '进入全屏';
    if (installHelp) installHelp.hidden = !ios || installed || enabled;
    if (installLink) installLink.hidden = !ios || installed || enabled;
    if (launchInfo) launchInfo.textContent = [
      '页面版本：' + (document.querySelector('meta[name="game-build"]')?.content || '未知'),
      '启动方式：' + (installed ? '主屏幕独立窗口' : '浏览器窗口'),
      '主屏幕信号：' + String(navigator.standalone),
      '独立显示模式：' + standaloneMedia.matches,
      'iOS 识别：' + ios,
      '全屏接口可用：' + supported,
      '浏览器：' + navigator.userAgent
    ].join('\n');
    status.textContent = enabled ? '已进入全屏，分辨率保持不变。'
      : installed ? '已从主屏幕独立启动，没有浏览器地址栏。系统状态栏和底部指示条由系统控制，网页不能强制隐藏。'
      : failureMessage ? failureMessage
      : !supported && ios ? '此版本 iOS 浏览器不支持整页全屏，包括 Safari 和 Chrome。请按下方说明从主屏幕启动。'
      : !supported ? '当前浏览器不支持网页全屏，游戏仍可正常游玩。'
      : autoAttempted ? '可点击上方按钮再次进入全屏。' : '首次触摸并松开游戏区域后尝试全屏。';
  }
  function failed(restoreDialog) {
    failureMessage = ios
      ? 'iOS 未允许整页全屏。Safari 和 Chrome 都可能受此限制，请按下方说明添加到主屏幕；游戏仍可正常游玩。'
      : '浏览器未允许全屏，可点击上方按钮重试；不影响游戏。';
    update();
    // Manual failures must stay visible instead of silently closing settings.
    const dialog = document.getElementById('settings');
    if (restoreDialog && !active() && !standalone() && dialog && !dialog.open) {
      window.__offline.cc?.game.pause();
      dialog.showModal();
    }
  }
  function enter(restoreDialog = false) {
    const method = requestMethod();
    if (!method || active() || standalone()) {update(); return;}
    failureMessage = '';
    try {
      // Fullscreen the whole page, not just the canvas, so settings/loading and
      // save controls remain available. Legacy WebKit takes no options object.
      const result = method === root.requestFullscreen
        ? method.call(root, {navigationUI:'hide'}) : method.call(root);
      const finish = () => active() ? update() : failed(restoreDialog);
      if (result && typeof result.then === 'function') result.then(finish, () => failed(restoreDialog));
      // Legacy WebKit returns no Promise; wait briefly for fullscreenchange,
      // then verify the actual state rather than treating a no-op as success.
      else setTimeout(finish, 400);
    } catch {failed(restoreDialog);}
  }
  function stopAuto() {
    autoAttempted = true;
    canvas.removeEventListener('touchend', firstTouch);
  }
  function firstTouch(event) {
    if (!event.isTrusted || event.touches?.length || window.__offline.portrait?.blocked) return;
    stopAuto();
    enter();
  }
  button.onclick = () => {
    stopAuto();
    if (!active() && (standalone() || !requestMethod())) {update(); return;}
    // Close the modal before changing the fullscreen top layer. The existing
    // settings close handler resumes the game, without consuming this gesture.
    const dialog = document.getElementById('settings');
    const wasOpen = !!dialog?.open;
    if (dialog?.open) dialog.close();
    if (!active()) {enter(wasOpen); return;}
    const exit = document.exitFullscreen || document.webkitExitFullscreen || document.webkitCancelFullScreen;
    try {
      if (typeof exit !== 'function') {status.textContent = '请通过浏览器返回操作退出全屏。'; return;}
      Promise.resolve(exit.call(document)).then(update, () => failed(wasOpen));
    } catch {failed(wasOpen);}
  };
  document.addEventListener('fullscreenchange', update);
  document.addEventListener('webkitfullscreenchange', update);
  // Home Screen launch is not document.fullscreenElement and has no JS exit.
  if (standaloneMedia.addEventListener) standaloneMedia.addEventListener('change', update);
  else standaloneMedia.addListener?.(update);
  // The game's native touch-end listener was registered earlier in platform.js;
  // let it finish first. Passive + no preventDefault keeps dragging unchanged.
  if (requestMethod() && !standalone()) canvas.addEventListener('touchend', firstTouch, {passive:true});
  update();
})();
