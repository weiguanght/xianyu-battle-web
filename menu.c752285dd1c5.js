/* Anchor DOM entries to the ORIGINAL Cocos menus. Layout refreshes only on
 * menu lifecycle/resize events, never by continuously polling the scene. */
(() => {
  const state = window.__offline;
  const menu = state.menuUI = {};
  const offlineButton = document.getElementById('settings-toggle');
  const skillButton = document.getElementById('skills-toggle');
  const rankButton = document.getElementById('rank-toggle');
  const canvas = document.getElementById('GameCanvas');
  const patched = new WeakSet();
  let home, settings, settingAnimation, installed = false, queued = false;
  const visible = node => !!(node?.isValid && node.activeInHierarchy);
  const modalOpen = () => ['settings','skills-dialog','rank-dialog'].some(id => document.getElementById(id).open);
  function covered(node) {
    // Only inspect already-registered dialog roots on UI changes. Permanent
    // currency/tab bars belong to the homepage, not a popup covering it.
    for (const other of window.rd?.UI?._dialogDict?.values() || []) {
      if (other === node || !visible(other) || /common.*(?:top|bottom)|(?:top|bottom).*common/i.test(other.name)) continue;
      if (other.parent === node.parent && (other.zIndex > node.zIndex
        || other.zIndex === node.zIndex && other.getSiblingIndex() > node.getSiblingIndex())) return true;
    }
    return false;
  }
  function camera() {
    const cc = state.cc;
    return cc.find('Canvas/Camera')?.getComponent(cc.Camera);
  }
  function screen(point, camera) {
    if (state.portrait) return state.portrait.project(point,camera,canvas);
    const pixel = camera.worldToScreen(point), rect = canvas.getBoundingClientRect();
    return {x:rect.left + pixel.x / canvas.width * rect.width,
      y:rect.top + (1 - pixel.y / canvas.height) * rect.height};
  }
  function anchorSkills() {
    const cc = state.cc, cam = camera();
    const button = window.rd.Utils.getNodeByName(home._subPrefab, 'setBtn');
    const transform = button?.getComponent(cc.UITransform);
    if (!cam || !transform || !visible(button)) return;
    const rect = transform.getBoundingBoxToWorld();
    const top = screen(new cc.Vec3(rect.x, rect.y + rect.height, 0), cam);
    const bottom = screen(new cc.Vec3(rect.x + rect.width, rect.y, 0), cam);
    const width = Math.min(96, Math.max(64, (bottom.x - top.x) * 1.4));
    const height = Math.max(36, (bottom.y - top.y) * .7);
    const left = Math.max(4, Math.min((state.portrait?.getFrame().width ?? innerWidth) - width - 4, (top.x + bottom.x - width) / 2));
    Object.assign(skillButton.style, {left:left + 'px', top:(bottom.y + 6) + 'px', width:width + 'px', height:height + 'px'});
    skillButton.hidden = false;
    if (state.rank?.ready) {
      Object.assign(rankButton.style, {left:left + 'px', top:(bottom.y + height + 12) + 'px', width:width + 'px', height:height + 'px'});
      rankButton.hidden = false;
    }
  }
  function anchorOffline() {
    const cc = state.cc, cam = camera();
    const root = settings._setBtnRoot, transform = root?.getComponent(cc.UITransform);
    if (!cam || !transform || !visible(root)) return;
    // The original settings button row is empty in offline mode (online
    // logout, privacy and redemption buttons are hidden). Use its center.
    const layout = root.getChildByName('layout'), y = layout?.position.y ?? 36;
    const top = screen(transform.convertToWorldSpaceAR(new cc.Vec3(-90, y + 39.5, 0)), cam);
    const bottom = screen(transform.convertToWorldSpaceAR(new cc.Vec3(90, y - 39.5, 0)), cam);
    const height = Math.max(44, bottom.y - top.y);
    Object.assign(offlineButton.style, {left:top.x + 'px', top:((top.y + bottom.y - height) / 2) + 'px',
      width:(bottom.x - top.x) + 'px', height:height + 'px'});
    offlineButton.hidden = false;
  }
  menu.refresh = () => {
    state.trash?.refresh();
    offlineButton.hidden = true; skillButton.hidden = true; rankButton.hidden = true;
    if (!state.cc || !canvas.width || !canvas.height || modalOpen()) return;
    if (visible(settings?.node)) {
      if (!settingAnimation?.isPlaying && !covered(settings.node)) anchorOffline();
      return;
    }
    if (state.sandbox?.ready && visible(home?.node) && home._subPrefab && !covered(home.node)) anchorSkills();
  };
  function install() {
    if (installed || !state.cc) return;
    installed = true;
    state.cc.view.on?.('canvas-resize', menu.requestRefresh);
    state.cc.director.on(state.cc.Director.EVENT_AFTER_SCENE_LAUNCH, menu.requestRefresh);
  }
  menu.requestRefresh = () => {
    menu.refresh(); install();
    if (queued) return;
    queued = true;
    // Cocos Widgets apply their final layout during a frame, after resize.
    state.cc?.director.once(state.cc.Director.EVENT_AFTER_DRAW, () => {queued = false; menu.refresh();});
  };
  // Modal dialogs may be open while editing; they do not change which native
  // page is underneath. Registered Cocos popups and battle transitions do.
  menu.isHome = () => visible(home?.node) && !!home._subPrefab && !covered(home.node) && !window.gg?.Game?._inGame;
  menu.setHome = ui => {home = ui; if (!ui) state.rank?.close(); menu.requestRefresh();};
  for (const type of ['resize','orientationchange']) window.addEventListener(type, menu.requestRefresh);
  for (const type of ['fullscreenchange','webkitfullscreenchange']) document.addEventListener(type, menu.requestRefresh);
  for (const id of ['settings','skills-dialog','rank-dialog']) document.getElementById(id).addEventListener('close', menu.requestRefresh);
  menu.patchExport = (module, value, key) => {
    // This build exports an abstract UIManager class plus the actual concrete
    // singleton as default. Its menu methods live on the singleton, not the
    // abstract class prototype.
    if (module.endsWith('/UIManager.ts') && key === 'default' && value?._handleDialog && !patched.has(value)) {
      for (const method of ['_handleDialog','hideDialog','destroyDialog','clearDialog']) {
        const original = value[method]; if (!original) continue;
        value[method] = function(...args) {const result = original.apply(this,args); menu.requestRefresh(); return result;};
      }
      patched.add(value);
    }
    if (typeof value !== 'function' || patched.has(value)) return;
    const p = value.prototype;
    if (module.endsWith('/SetUI.ts') && key === 'SetUI') {
      const show = p.show, disable = p.onDisable, close = p._onCloseBtn;
      p.show = function(...args) {
        const result = show.apply(this,args); settings = this;
        settingAnimation = this._uiAnim?.getState(this.getUIAniName(true));
        this._uiAnim?.once(state.cc.Animation.EventType.FINISHED, menu.requestRefresh);
        menu.requestRefresh(); return result;
      };
      p.onDisable = function(...args) {
        if (settings === this) {settings = null; settingAnimation = null; menu.requestRefresh();}
        return disable?.apply(this,args);
      };
      p._onCloseBtn = function(...args) {
        if (!this.isUIAnimPlaying && settings === this) {
          // Do not leave a clickable DOM entry over the shrinking menu.
          settingAnimation = {isPlaying:true}; menu.refresh();
        }
        return close.apply(this,args);
      };
      patched.add(value);
    }
  };
})();
