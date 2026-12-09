/* Upright portrait only. Native screen lock where available; a non-dismissible
 * modal plus an engine pause lease enforces the rule on browsers (e.g. iOS)
 * which cannot lock the physical display. No polling, save or DPR changes. */
(() => {
  const state = window.__offline;
  const portrait = state.portrait = {blocked:false,ready:false,lockStatus:'unknown'};
  const guard = document.getElementById('portrait-guard');
  const status = document.getElementById('portrait-lock-status');
  const retry = document.getElementById('portrait-lock-retry');
  const gameDiv = document.getElementById('GameDiv');
  let pendingLock, changingFullscreen = false, lease = false, externalPause = false;
  let engine, pause, resume;

  function wrongOrientation() {
    const type = window.screen?.orientation?.type;
    if (type === 'portrait-secondary' || window.orientation === 180) return true;
    // A software keyboard must not be mistaken for a physical rotation.
    const input = document.activeElement;
    const editing = input?.tagName === 'TEXTAREA' || input?.tagName === 'INPUT'
      && /^(text|number|search|url|tel|email|password)$/.test(input.type);
    const upright = type === 'portrait-primary' || window.orientation === 0;
    return innerWidth > innerHeight && !(editing && upright);
  }
  function showGuard() {
    if (portrait.blocked && !changingFullscreen && !guard.open) guard.showModal();
  }
  function refreshStatus() {
    const text = {unknown:'正在检查竖屏锁定支持…',locking:'正在请求锁定正向竖屏…',
      locked:'已请求锁定正向竖屏。请保持设备竖直。',
      unsupported:'当前浏览器不支持方向锁定；横置时游戏会暂停，转回竖屏后继续。',
      denied:'浏览器未允许方向锁定；可重试全屏锁定，或直接转回竖屏继续。'};
    status.textContent = text[portrait.lockStatus];
    retry.disabled = portrait.lockStatus === 'locking' || changingFullscreen;
    retry.hidden = portrait.lockStatus === 'unsupported';
  }
  portrait.refresh = () => {
    const blocked = wrongOrientation(), changed = blocked !== portrait.blocked;
    portrait.blocked = blocked;
    document.documentElement.dataset.portraitBlocked = String(blocked);
    if (gameDiv) gameDiv.inert = blocked;
    if (blocked) {
      if (changed) window.__platform?.cancelInput?.();
      if (engine) {lease = true; pause();}
      showGuard();
    } else {
      if (guard.open) guard.close();
      if (engine && lease) {lease = false; if (!externalPause) resume();}
    }
    if (changed) state.menuUI?.requestRefresh();
    refreshStatus();
  };
  portrait.attach = cc => {
    if (portrait.ready) return;
    engine = cc.game; pause = engine.pause.bind(engine); resume = engine.resume.bind(engine);
    externalPause = engine.isPaused();
    // Track OTHER pause owners. Closing a settings dialog or returning from
    // the background must not resume a landscape game; rotating back must not
    // resume a settings/user pause which was already active.
    engine.pause = function(...args) {externalPause = true; return pause(...args);};
    engine.resume = function(...args) {
      externalPause = false;
      if (portrait.blocked) {lease = true; return pause();}
      return resume(...args);
    };
    portrait.ready = true; portrait.refresh();
  };
  portrait.requestLock = () => {
    if (pendingLock) return pendingLock;
    const orientation = window.screen?.orientation;
    if (typeof orientation?.lock !== 'function') {
      portrait.lockStatus = 'unsupported'; refreshStatus(); return Promise.resolve(false);
    }
    portrait.lockStatus = 'locking'; refreshStatus();
    let request;
    try {request = orientation.lock('portrait-primary');}
    catch {portrait.lockStatus = 'denied'; refreshStatus(); return Promise.resolve(false);}
    pendingLock = Promise.resolve(request).then(() => {
      portrait.lockStatus = 'locked'; return true;
    }, () => {portrait.lockStatus = 'denied'; return false;}).finally(() => {
      pendingLock = null; portrait.refresh();
    });
    return pendingLock;
  };
  retry.addEventListener('click', async () => {
    changingFullscreen = true; refreshStatus();
    // Fullscreen is often a prerequisite on Android. Keep the pause lease
    // while temporarily closing the modal to enter the fullscreen top layer.
    if (guard.open) guard.close();
    try {
      const root = document.documentElement;
      const request = root.requestFullscreen || root.webkitRequestFullscreen;
      if (!document.fullscreenElement && !document.webkitFullscreenElement && typeof request === 'function') {
        try {await request.call(root);} catch { /* Portrait guard remains enforced. */ }
      }
      await portrait.requestLock();
    } finally {changingFullscreen = false; portrait.refresh();}
  });
  guard.addEventListener('cancel', event => event.preventDefault());
  guard.addEventListener('close', showGuard); // Programmatic close cannot bypass the restriction.
  for (const name of ['resize','orientationchange','pageshow']) window.addEventListener(name, portrait.refresh);
  window.screen?.orientation?.addEventListener?.('change', portrait.refresh);
  for (const name of ['fullscreenchange','webkitfullscreenchange']) document.addEventListener(name, () => {
    // Put the guard above a newly created fullscreen top-layer element.
    if (portrait.blocked && guard.open) guard.close();
    portrait.refresh(); portrait.requestLock();
  });
  document.addEventListener('visibilitychange', portrait.refresh);
  portrait.refresh(); portrait.requestLock();
})();
