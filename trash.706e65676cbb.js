/* Optional main-battle trash target. Clear live battlefield units through the
 * ORIGINAL pool lifecycle; dropping a deployed card uses the original unlink
 * operation. Never grant kill XP, drops, refunds, or remove recruitment cards. */
(() => {
  const state = window.__offline;
  const trash = state.trash = {ready:false};
  const key = 'DbOfflineDeleteButton';
  const button = document.getElementById('battle-trash');
  const message = document.getElementById('battle-trash-status');
  const toggle = document.getElementById('delete-button-enabled');
  const settingStatus = document.getElementById('delete-setting-status');
  const canvas = document.getElementById('GameCanvas');
  const patched = new WeakSet();
  const doubleDelay = 320, holdDelay = 650, moveSlop = 12;
  let down, singleTimer, holdTimer, messageTimer, activeDrag, canceledDrop = false;

  function requireReady() {
    if (!trash.ready || !window.gg?.App?.Account?.isInit || state.suspendSave) {
      throw new Error('请等待游戏加载完成后再操作');
    }
  }
  const enabled = () => window.gg?.App?.Account?.getValueByKey(key) === true;
  trash.getEnabled = () => {requireReady(); return enabled();};
  trash.refreshSettings = () => {
    toggle.checked = enabled(); toggle.disabled = !trash.ready;
    settingStatus.textContent = trash.ready ? '默认关闭；切换后立即生效，随本机存档保存。' : '游戏加载完成后可使用';
  };
  trash.saveEnabled = value => {
    requireReady();
    if (typeof value !== 'boolean') throw new Error('删除按钮开关必须为开启或关闭');
    state.storageError = null;
    window.gg.App.Account.saveValueByKey(key, value);
    window.gg.App.Account.Save(); state.flushSaves();
    trash.refresh();
    if (state.storageError) throw new Error('开关已生效，但本机存档写入失败，请允许浏览器存储后重试');
    return value;
  };
  toggle.addEventListener('change', () => {
    try {trash.saveEnabled(toggle.checked); settingStatus.textContent = '删除按钮已' + (toggle.checked ? '开启' : '关闭') + '，立即生效。';}
    catch (error) {toggle.checked = enabled(); settingStatus.textContent = error.message;}
  });
  document.getElementById('settings').addEventListener('close', trash.refreshSettings);
  trash.initialize = () => {trash.ready = true; trash.refreshSettings(); trash.refresh();};

  const visible = node => !!(node?.isValid && node.activeInHierarchy);
  function usable() {
    const game = window.gg?.Game;
    if (!trash.ready || !enabled() || state.suspendSave || !game?._inGame || !game._isInit
      || !game.Data?.isInGame || state.cc?.game.isPaused()
      || ['settings','skills-dialog','rank-dialog'].some(id => document.getElementById(id).open)) return false;
    // These are registered native dialogs, not a walk through the scene tree.
    for (const node of window.rd?.UI?._dialogDict?.values() || []) {
      if (visible(node) && node.name !== 'gameUI' && !/common.*(?:top|bottom)|(?:top|bottom).*common/i.test(node.name)) return false;
    }
    return visible(game.player?.bagMgr?._buyBtn);
  }
  function camera() {
    const cc = state.cc, game = window.gg?.Game;
    const root = game?._curGameNode || cc?.director.getScene()?.getChildByName('mainGame');
    return root?.getChildByName('cameraRoot')?.getChildByName('Camera')?.getComponent(cc.Camera);
  }
  function screen(point, cam) {
    if (state.portrait) return state.portrait.project(point,cam,canvas);
    const pixel = cam.worldToScreen(point), rect = canvas.getBoundingClientRect();
    return {x:rect.left + pixel.x / canvas.width * rect.width,
      y:rect.top + (1 - pixel.y / canvas.height) * rect.height};
  }
  function cancelGesture() {
    clearTimeout(singleTimer); clearTimeout(holdTimer);
    singleTimer = holdTimer = null;
    const id = down?.id; down = null;
    button.classList.remove('is-holding');
    if (id != null && button.hasPointerCapture?.(id)) button.releasePointerCapture(id);
  }
  function resetDrag(drag) {
    if (drag && activeDrag !== drag) return;
    activeDrag = null;
    button.classList.remove('is-drop-target','is-dragging');
  }
  trash.cancelInput = () => {cancelGesture(); resetDrag();};
  trash.refresh = () => {
    if (!usable() || !canvas.width || !canvas.height) {
      button.hidden = true; message.hidden = true;
      cancelGesture(); resetDrag(); return;
    }
    const cc = state.cc, cam = camera();
    const transform = window.gg.Game.player.bagMgr._buyBtn.getComponent(cc.UITransform);
    if (!cam || !transform) {button.hidden = true; cancelGesture(); resetDrag(); return;}
    const rect = transform.getBoundingBoxToWorld();
    const top = screen(new cc.Vec3(rect.x,rect.y + rect.height,0),cam);
    const bottom = screen(new cc.Vec3(rect.x + rect.width,rect.y,0),cam);
    const width = Math.min(64,Math.max(44,(bottom.x-top.x) * .48));
    const desiredHeight = Math.min(40,Math.max(32,(bottom.y-top.y) * .58));
    // Keep the target below recruitment within the logical portrait frame.
    const height = Math.min(desiredHeight,(state.portrait?.getFrame().height ?? innerHeight)-bottom.y-6);
    if (height < 16) {button.hidden = true; cancelGesture(); resetDrag(); return;}
    const left = Math.max(4,Math.min((state.portrait?.getFrame().width ?? innerWidth)-width-4,(top.x+bottom.x-width)/2));
    const y = bottom.y+4;
    Object.assign(button.style,{left:left+'px',top:y+'px',width:width+'px',height:height+'px',padding:height<28?'2px':'4px'});
    button.hidden = false;
  };
  function notify(text) {
    clearTimeout(messageTimer); message.textContent = text; message.hidden = false;
    messageTimer = setTimeout(() => {message.hidden = true;},1800);
  }
  trash.clearBattle = side => {
    requireReady();
    if (!['player','opponent','both'].includes(side)) throw new Error('请选择我方、对方或双方');
    if (!usable()) throw new Error('请先开启删除按钮，并在主玩法战斗中使用');
    const game = window.gg.Game, result = {player:0,opponent:0};
    const targets = side === 'both' ? [['player',game.player],['opponent',game.aiPlayer]]
      : [[side,side === 'player' ? game.player : game.aiPlayer]];
    for (const [name,camp] of targets) {
      const mgr = camp?.soldierMgr;
      if (!mgr) continue;
      // Cancel in-flight spawns from BEFORE this clear; later normal spawning
      // still works. Do not call exitGame(), reset unlocks, or change camp HP.
      mgr._sessionVersion++;
      const units = new Set([...mgr.allSoldier,...mgr.allBattleSoldier]);
      for (const node of mgr._spawnedSoldiers) {
        const unit = node?.getComponent('SoldierBase');
        if (unit) units.add(unit);
      }
      for (const unit of units) {
        // _spawnedSoldiers retains pooled history and transferred units. The
        // CURRENT owner and active node, not an old Set membership, decide.
        if (unit?.uow !== camp || !visible(unit.node)
          || ![state.SoldierType.soldier,state.SoldierType.hero].includes(unit.data?.type)) continue;
        const node = unit.node;
        window.rd.Pool.putNode(node); // onDisable unregisters bodies/AI/buffs.
        game.player?.soldierMgr?._spawnedSoldiers.delete(node);
        game.aiPlayer?.soldierMgr?._spawnedSoldiers.delete(node);
        result[name]++;
      }
    }
    game.player?.soldierMgr?._refreshColumnStats();
    game.aiPlayer?.soldierMgr?._refreshColumnStats();
    game.markSortDirty();
    return result;
  };
  function act(side) {
    try {
      const result = trash.clearBattle(side);
      notify(side === 'both' ? `已清除双方战斗单位：我方 ${result.player}，对方 ${result.opponent}`
        : `已清除${side === 'player' ? '我方' : '对方'} ${result[side]} 个战斗单位`);
    } catch (error) {if (!button.hidden) notify(error.message);}
  }
  function scheduleSingle() {
    if (singleTimer != null) {clearTimeout(singleTimer); singleTimer = null; act('opponent'); return;}
    singleTimer = setTimeout(() => {singleTimer = null; act('player');},doubleDelay);
  }
  function inside(x,y) {
    if (button.hidden) return false;
    const r = button.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  }
  button.addEventListener('pointerdown', event => {
    if (!usable() || activeDrag || down || !event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    const double = singleTimer != null;
    clearTimeout(singleTimer); singleTimer = null;
    down = {id:event.pointerId,x:event.clientX,y:event.clientY,double,held:false};
    button.setPointerCapture?.(event.pointerId);
    button.classList.add('is-holding');
    holdTimer = setTimeout(() => {
      holdTimer = null;
      if (!down || !usable()) return cancelGesture();
      down.held = true; act('both'); button.classList.remove('is-holding');
    },holdDelay);
  });
  button.addEventListener('pointermove', event => {
    if (down?.id !== event.pointerId) return;
    if (Math.hypot(event.clientX-down.x,event.clientY-down.y) > moveSlop || !inside(event.clientX,event.clientY)) cancelGesture();
  });
  button.addEventListener('pointerup', event => {
    if (down?.id !== event.pointerId) return;
    event.preventDefault();
    const click = down; down = null;
    clearTimeout(holdTimer); holdTimer = null; button.classList.remove('is-holding');
    if (button.hasPointerCapture?.(event.pointerId)) button.releasePointerCapture(event.pointerId);
    if (!click.held && usable() && inside(event.clientX,event.clientY)) {
      if (click.double) act('opponent'); else scheduleSingle();
    }
  });
  for (const type of ['pointercancel','lostpointercapture']) button.addEventListener(type, () => {if (down) cancelGesture();});
  button.addEventListener('contextmenu', event => event.preventDefault());
  button.addEventListener('dblclick', event => event.preventDefault());
  button.addEventListener('click', event => {
    event.preventDefault(); // Pointer gestures have already been handled above.
    if (event.detail === 0 && !activeDrag && usable()) scheduleSingle(); // Keyboard / assistive activation.
  });
  window.addEventListener('blur', cancelGesture);
  document.addEventListener('visibilitychange', () => {if (document.hidden) cancelGesture();});

  function removable(column) {
    const bag = window.gg?.Game?.player?.bagMgr, grid = column?.bindGrid;
    return usable() && column?.uow === window.gg.Game.player && visible(column.node)
      && grid && bag.grids.includes(grid) && grid.bindColumn === column
      && column.data && !column.data.isBag && !column.data.isInteractionLocked && !column.data.isAni;
  }
  function overTrash(drag) {
    const cam = camera(), node = drag._moveRoot || drag.node;
    if (!cam || !node) return false;
    const projected = screen(node.worldPosition,cam);
    const point = state.portrait?.toClient(projected) || projected;
    return inside(point.x,point.y);
  }
  trash.patchExport = (module,value,exportName) => {
    const name = module.split('/').pop().replace('.ts','');
    if (exportName !== name || typeof value !== 'function' || patched.has(value)) return;
    const p = value.prototype;
    if (name === 'GameMgr') {
      const create = p.createScene;
      p.createScene = async function(...args) {
        cancelGesture(); resetDrag(); button.hidden = true; message.hidden = true;
        try {return await create.apply(this,args);}
        finally {state.menuUI?.requestRefresh();}
      };
      for (const method of ['exitGame','gameOver','gamePause','gameResume']) {
        const original = p[method];
        if (!original) continue;
        p[method] = function(...args) {
          cancelGesture(); resetDrag(); message.hidden = true;
          const result = original.apply(this,args); state.menuUI?.requestRefresh(); return result;
        };
      }
      patched.add(value);
    }
    if (name === 'BagTouchCtl') {
      const end = p._touchEnd;
      p._touchEnd = function(event,...args) {
        const before = canceledDrop;
        // Cocos also emits node TOUCH_CANCEL for a NORMAL release outside the
        // source card. The underlying input code distinguishes that from a
        // real OS/browser cancellation; normal out-of-card drops must work.
        const code = event.getEventCode?.() ?? event.type;
        canceledDrop = before || code === state.cc.Node.EventType.TOUCH_CANCEL;
        try {
          // A real browser/rotation cancellation must NOT commit a normal
          // placement either. Recycle the drag preview, retaining its source.
          if (code === state.cc.Node.EventType.TOUCH_CANCEL && this._dragColumn
            && typeof event.getID === 'function' && this._touchID === event.getID()) {
            const drag = this._dragColumn;
            this._touchID = -1; this._dragColumn = null;
            this._bagColumn?.data?.changeSelectState(false);
            drag._hideLink?.();
            this._uow?.bagMgr?.grids.forEach(grid => grid.refreshSelect?.(false));
            drag._removeSelf(); resetDrag(drag);
            return;
          }
          return end.call(this,event,...args);
        }
        finally {canceledDrop = before;}
      };
      patched.add(value);
    }
    if (name === 'DragColumn') {
      const start = p.touchStart, move = p.touchMove, end = p.touchEnd;
      p.touchStart = function(...args) {
        const result = start.apply(this,args);
        if (usable()) {
          cancelGesture(); activeDrag = this;
          // Mouse-up must still reach the original canvas input backend.
          button.classList.add('is-dragging');
        }
        return result;
      };
      p.touchMove = function(...args) {
        const result = move.apply(this,args);
        if (activeDrag === this) {
          const hit = removable(this._bagColumn) && overTrash(this);
          button.classList.toggle('is-drop-target',hit);
          if (hit) {
            this._hideLink();
            this._uow.bagMgr.grids.forEach(grid => grid.refreshSelect?.(false));
          }
        }
        return result;
      };
      p.touchEnd = function(...args) {
        try {
          if (!canceledDrop && activeDrag === this && removable(this._bagColumn) && overTrash(this)) {
            const column = this._bagColumn, camp = column.uow;
            this._hideLink(); camp.bagMgr.grids.forEach(grid => grid.refreshSelect?.(false));
            this._removeSelf();
            column.unBingGrid(true); // Also dissolves a composed hero, retaining its other letter.
            camp.requestPushRefresh?.(); notify('已移除我方格子上的字块（不返还资源）');
            return;
          }
          return end.apply(this,args);
        } finally {resetDrag(this);}
      };
      patched.add(value);
    }
  };
})();
