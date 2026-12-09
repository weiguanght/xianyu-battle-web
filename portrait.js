/* Fixed portrait coordinates for the engine AND all DOM controls. Native
 * orientation locking is best-effort; unsupported browsers compensate the
 * display transform instead. Rotation never opens a prompt or pauses gameplay. */
(() => {
  const state = window.__offline;
  const portrait = state.portrait = {ready:false,lockStatus:'unknown'};
  const rootStyle = document.documentElement.style;
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
    || navigator.maxTouchPoints > 0 && window.matchMedia?.('(pointer: coarse)').matches;
  let frame, viewport, pendingLock;
  const normalize = angle => (angle % 360 + 360) % 360;
  function deviceAngle(w,h) {
    const orientation = window.screen?.orientation;
    const raw = Number.isFinite(window.orientation) ? window.orientation : orientation?.angle;
    const angle = Number.isFinite(raw) ? normalize(raw) : null;
    // The viewport is authoritative when a desktop/emulated browser reports
    // a stale screen orientation, but a real device angle selects the side.
    if (w > h) return angle === 90 || angle === 270 ? angle
      : orientation?.type === 'landscape-secondary' ? 270 : 90;
    return angle === 180 || orientation?.type === 'portrait-secondary' ? 180 : 0;
  }
  portrait.getFrame = () => ({...frame});
  portrait.toLocal = point => {
    const dx = (point.clientX ?? point.x) - viewport.width / 2;
    const dy = (point.clientY ?? point.y) - viewport.height / 2;
    const r = frame.angle * Math.PI / 180, cos = Math.cos(r), sin = Math.sin(r);
    return {x:dx*cos + dy*sin + frame.width/2,y:-dx*sin + dy*cos + frame.height/2};
  };
  portrait.toClient = point => {
    const dx = point.x - frame.width/2, dy = point.y - frame.height/2;
    const r = frame.angle * Math.PI / 180, cos = Math.cos(r), sin = Math.sin(r);
    return {x:dx*cos - dy*sin + viewport.width/2,y:dx*sin + dy*cos + viewport.height/2};
  };
  portrait.project = (point,camera,canvas) => {
    const pixel = camera.worldToScreen(point);
    return {x:pixel.x/canvas.width*frame.width,y:(1-pixel.y/canvas.height)*frame.height};
  };
  portrait.refresh = () => {
    const w = innerWidth, h = innerHeight, input = document.activeElement;
    const editing = input?.tagName === 'TEXTAREA' || input?.tagName === 'INPUT'
      && /^(text|number|search|url|tel|email|password)$/.test(input.type);
    const upright = window.screen?.orientation?.type === 'portrait-primary' || window.orientation === 0;
    // A keyboard reduces height without swapping the viewport width. Keep the
    // upright layout in that case; an actual rotation still changes the frame.
    const keyboard = mobile && frame && editing && upright && w > h && w === viewport.width;
    const next = keyboard ? {...frame} : mobile
      ? {width:Math.min(w,h),height:Math.max(w,h),angle:-deviceAngle(w,h) || 0}
      : {width:Math.min(w,h*9/16),height:h,angle:0};
    const changed = frame && (next.width !== frame.width || next.height !== frame.height
      || next.angle !== frame.angle || w !== viewport.width || h !== viewport.height);
    if (changed) {window.__platform?.cancelInput?.(); state.trash?.cancelInput?.();}
    frame = next; viewport = {width:w,height:h};
    rootStyle.setProperty('--portrait-width',frame.width+'px');
    rootStyle.setProperty('--portrait-height',frame.height+'px');
    rootStyle.setProperty('--portrait-angle',frame.angle+'deg');
    // Remap physical safe-area insets into the fixed portrait coordinate axes.
    const names = ['top','right','bottom','left'];
    const turns = normalize(frame.angle)/90;
    names.forEach((name,i) => rootStyle.setProperty('--portrait-safe-'+name,
      'env(safe-area-inset-'+names[(i+turns)%4]+', 0px)'));
    if (changed) window.__platform?.resize?.();
    state.menuUI?.requestRefresh();
  };
  portrait.attach = () => {portrait.ready = true; portrait.refresh();};
  portrait.requestLock = () => {
    if (pendingLock) return pendingLock;
    const orientation = window.screen?.orientation;
    if (typeof orientation?.lock !== 'function') {
      portrait.lockStatus = 'unsupported'; return Promise.resolve(false);
    }
    portrait.lockStatus = 'locking';
    let request;
    try {request = orientation.lock('portrait-primary');}
    catch {portrait.lockStatus = 'denied'; return Promise.resolve(false);}
    pendingLock = Promise.resolve(request).then(() => {
      portrait.lockStatus = 'locked'; return true;
    }, () => {portrait.lockStatus = 'denied'; return false;}).finally(() => {
      pendingLock = null; portrait.refresh();
    });
    return pendingLock;
  };
  for (const name of ['resize','orientationchange','pageshow']) window.addEventListener(name, portrait.refresh);
  window.screen?.orientation?.addEventListener?.('change', portrait.refresh);
  for (const name of ['fullscreenchange','webkitfullscreenchange']) document.addEventListener(name, () => {
    portrait.refresh(); portrait.requestLock();
  });
  document.addEventListener('visibilitychange', portrait.refresh);
  // Retrying during user activation also covers platforms requiring a gesture.
  document.addEventListener('touchend', () => portrait.requestLock(), {passive:true});
  portrait.refresh(); portrait.requestLock();
})();
