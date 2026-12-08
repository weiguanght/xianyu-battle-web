/* Optional, player-only main-game cheats. Keep original recruitment costs,
 * deployment, unit stats, AI, and shared config tables. Snapshot each round so
 * editing settings during combat never changes an already running round. */
(() => {
  const state = window.__offline;
  const cheats = state.cheats = {ready:false};
  const key = 'DbOfflineGameplayCheats';
  const defaults = Object.freeze({customGrid:false,gridCount:28,heroesOnly:false,recruitMode:'hero',customLevel:false,recruitLevel:1});
  const classes = {}, patched = new WeakSet(), rounds = new WeakMap();
  const recruitedHeroes = new WeakSet();
  const form = document.getElementById('cheats-form');
  const status = document.getElementById('cheats-status');
  const customGrid = document.getElementById('cheat-custom-grid');
  const gridCount = document.getElementById('cheat-grid-count');
  const heroesOnly = document.getElementById('cheat-heroes-only');
  const recruitMode = document.getElementById('cheat-recruit-mode');
  const customLevel = document.getElementById('cheat-custom-level');
  const level = document.getElementById('cheat-recruit-level');

  function requireReady() {
    if (!cheats.ready || !window.gg?.App?.Account?.isInit || state.suspendSave) {
      throw new Error('请等待游戏加载完成后再操作');
    }
  }
  function validate(settings) {
    // Previous versions stored only these four fields. Interpret fullGrid as
    // customGrid=on + 28 cells, keeping the original complete-hero behavior.
    // Only migrate a wholly old shape; malformed new fields must not be ignored.
    if (settings && typeof settings === 'object' && !Array.isArray(settings)
      && !['customGrid','gridCount','recruitMode'].some(name => name in settings)) {
      settings = {...settings,customGrid:settings.fullGrid,gridCount:28,recruitMode:'hero'};
    }
    if (!settings || typeof settings !== 'object' || Array.isArray(settings)
      || ['customGrid','heroesOnly','customLevel'].some(name => typeof settings[name] !== 'boolean')) {
      throw new Error('三个开关必须为开启或关闭，请重新选择');
    }
    if (!Number.isInteger(settings.gridCount) || settings.gridCount < 1 || settings.gridCount > 28) {
      throw new Error('开局格子数必须是 1–28 的整数');
    }
    if (!['hero','singleHero'].includes(settings.recruitMode)) {
      throw new Error('请选择完整武将或单字字块');
    }
    if (!Number.isInteger(settings.recruitLevel) || settings.recruitLevel < 1 || settings.recruitLevel > 5) {
      throw new Error('招兵等级必须是 1–5 的整数');
    }
    return {customGrid:settings.customGrid,gridCount:settings.gridCount,
      heroesOnly:settings.heroesOnly,recruitMode:settings.recruitMode,
      customLevel:settings.customLevel,recruitLevel:settings.recruitLevel};
  }
  function configured() {
    // Older saves and malformed imported settings use all original rules.
    try {return validate(window.gg?.App?.Account?.getValueByKey(key));}
    catch {return {...defaults};}
  }
  cheats.getSettings = () => {requireReady(); return configured();};
  cheats.saveSettings = settings => {
    requireReady();
    const validated = validate(settings); // Validate the whole draft before writing.
    state.storageError = null;
    window.gg.App.Account.saveValueByKey(key, validated);
    window.gg.App.Account.Save();
    state.flushSaves();
    if (state.storageError) throw new Error('设置已生效，但本机存档写入失败，请允许浏览器存储后重试');
    return {...validated};
  };
  function updateInputs() {
    gridCount.disabled = !cheats.ready || !customGrid.checked;
    recruitMode.disabled = !cheats.ready || !heroesOnly.checked;
    level.disabled = !cheats.ready || !customLevel.checked;
  }
  cheats.refreshSettings = () => {
    const settings = configured();
    customGrid.checked = settings.customGrid;
    gridCount.value = String(settings.gridCount);
    heroesOnly.checked = settings.heroesOnly;
    recruitMode.value = settings.recruitMode;
    customLevel.checked = settings.customLevel;
    level.value = String(settings.recruitLevel);
    document.getElementById('cheats-fields').disabled = !cheats.ready;
    document.getElementById('save-cheats').disabled = !cheats.ready;
    updateInputs();
    status.textContent = cheats.ready ? '只影响我方主玩法；保存后下场开局生效，当前对局不变。' : '游戏加载完成后可使用';
  };
  customGrid.onchange = heroesOnly.onchange = customLevel.onchange = updateInputs;
  form.onsubmit = event => {
    event.preventDefault();
    try {
      cheats.saveSettings({customGrid:customGrid.checked,gridCount:Number(gridCount.value),
        heroesOnly:heroesOnly.checked,recruitMode:recruitMode.value,
        customLevel:customLevel.checked,recruitLevel:Number(level.value)});
      status.textContent = '作弊设置已保存，下场主玩法生效。';
    } catch (error) {status.textContent = error.message;}
  };
  document.getElementById('settings').addEventListener('close', cheats.refreshSettings);
  cheats.initialize = () => {cheats.ready = true; cheats.refreshSettings();};

  const roundSettings = bag => bag?.uow?.isPlayer ? rounds.get(bag) : null;
  function heroRows(settings) {
    const db = window.gg.App.DbSoldier, T = state.SoldierType;
    const heroes = db.getHeroSoldierData().filter(data => data.type === T.hero);
    // Deduplicate the original heroes' component IDs: all 22 original letter
    // cards, with their original pairing/experience rules and no unlock filter.
    const pool = settings.recruitMode === 'singleHero'
      ? [...new Set(heroes.flatMap(data => data.mergeIDs || []))].map(id => db.getSoldierData(id)).filter(data => data?.type === T.singleHero)
      : heroes.slice();
    const count = classes.MapConfig.bagConfig.shopGridCount;
    if (pool.length < count) throw new Error('武将招兵数据尚未加载完成');
    // Sample without replacement: five distinct cards in either mode.
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i],pool[j]] = [pool[j],pool[i]];
    }
    return pool.slice(0,count).map(data => [data.value,1]);
  }
  function applyLevel(rows, settings) {
    const T = state.SoldierType, heroMax = classes.MapConfig.bagConfig.heroExp.length;
    return rows.map(([id,lv]) => {
      const data = window.gg.App.DbSoldier.getSoldierData(id);
      if (!data || ![T.soldier,T.singleHero,T.hero].includes(data.type)) return [id,lv];
      const max = data.type === T.soldier ? data.compose?.length : heroMax;
      return [id,max > 0 ? Math.min(settings.recruitLevel,max) : lv];
    });
  }
  cheats.patchExport = (module, value, exportName) => {
    const name = module.split('/').pop().replace('.ts','');
    if (name === 'MapConfig' && exportName === name) classes.MapConfig = value;
    if (exportName !== name || typeof value !== 'function' || patched.has(value)) return;
    const p = value.prototype;
    if (name === 'PlayerBagMgr') {
      const preload = p.preload, exit = p.exitGame;
      const grids = p._getInitGridKeys, obstacles = p._getInitObstacleGridKeys;
      p.preload = function(uow, ...args) {
        if (uow.isPlayer) rounds.set(this,Object.freeze(configured()));
        else rounds.delete(this);
        return preload.call(this,uow,...args);
      };
      p.exitGame = function(...args) {
        try {return exit.apply(this,args);}
        finally {rounds.delete(this);}
      };
      p._getInitGridKeys = function(...args) {
        const settings = roundSettings(this);
        if (!settings?.customGrid) return grids.apply(this,args);
        const [width,height] = classes.MapConfig.bagConfig.gridSizeCnt, keys = [];
        // Contiguous, bottom-first rows, expanding out from the center. Every
        // count includes the entrance (3_0) and has no isolated open cells.
        const center = Math.floor(width / 2);
        const columns = Array.from({length:width},(_,x) => x).sort((a,b) => Math.abs(a-center)-Math.abs(b-center) || a-b);
        for (let y = 0; y < height; y++) for (const x of columns) keys.push(`${x}_${y}`);
        return keys.slice(0,settings.gridCount);
      };
      p._getInitObstacleGridKeys = function(...args) {
        return roundSettings(this)?.customGrid ? [] : obstacles.apply(this,args);
      };
      patched.add(value);
    }
    if (name === 'BagMgrBase') {
      const refresh = p.refreshBagShop;
      p.refreshBagShop = function(data, ...args) {
        const settings = roundSettings(this);
        if (!settings || (!settings.heroesOnly && !settings.customLevel)) return refresh.call(this,data,...args);
        if (settings.heroesOnly) {
          data = heroRows(settings);
          this.bagShopMgr.resetLastRefreshBoostedSingleHeroFlags();
        }
        // Let the original shop generate ordinary random rows when only the
        // level switch is active; never mutate its templates or caller arrays.
        const rows = refresh.call(this,data,...args);
        if (settings.customLevel) this._shopData = applyLevel(rows,settings);
        return this._shopData;
      };
      patched.add(value);
    }
    if (name === 'BagColumn') {
      const init = p.init, settle = p._setBackParentAndScale;
      p.init = function(uow,id,lv,grid,isShop,...args) {
        recruitedHeroes.delete(this); // Original nodes are pooled and reused.
        const settings = roundSettings(uow.bagMgr);
        if (uow.isPlayer && isShop && settings?.heroesOnly && settings.recruitMode === 'hero'
          && window.gg.App.DbSoldier.getSoldierData(id)?.type === state.SoldierType.hero) {
          recruitedHeroes.add(this);
        }
        return init.call(this,uow,id,lv,grid,isShop,...args);
      };
      p._setBackParentAndScale = function(...args) {
        const result = settle.apply(this,args);
        if (recruitedHeroes.has(this) && this.uow.isPlayer && !this.data.isBag) {
          recruitedHeroes.delete(this);
          // Direct recruitment bypasses spelling/composition. On first actual
          // deployment perform the ORIGINAL hero unlock + initial spawn once.
          this.uow.soldierMgr.unLockSolider(this.data.value,this.data.weaponID || this.data.table.defaultWeaponID);
          this.battleColumn._defaultCreateTrigger();
        }
        return result;
      };
      patched.add(value);
    }
  };
})();
