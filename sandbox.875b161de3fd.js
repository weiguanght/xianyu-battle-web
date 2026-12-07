/* Opt-in local resources and free skill loadouts. Use the original value,
 * inventory, skill tables and battle effects; never touch ranks or AI stats. */
(() => {
  const state = window.__offline;
  const sandbox = state.sandbox = {ready:false, maxResources:999999999};
  const classes = {}, patched = new WeakSet();
  const profileKey = 'DbOfflineSkillLoadout'; // Inside Account: export/import/reset already own it.
  const limits = {active:2, passive:6};
  const toggle = document.getElementById('skills-toggle');
  const dialog = document.getElementById('skills-dialog');
  const form = document.getElementById('skills-form');
  const skillStatus = document.getElementById('skills-status');
  const fillButton = document.getElementById('fill-resources');
  const resourceStatus = document.getElementById('resource-status');
  const slots = {active:[], passive:[]};
  let home, wasPaused = false;

  function requireReady() {
    if (!sandbox.ready || !window.gg?.App?.Account?.isInit || state.suspendSave) {
      throw new Error('请等待游戏加载完成后再操作');
    }
  }
  function isHome() {return !!(home?.node?.isValid && home.node.activeInHierarchy && home._subPrefab);}
  function requireHome() {
    requireReady();
    if (!isHome()) throw new Error('请返回首页配置技能，当前战斗不会被修改');
  }
  function persist() {
    state.storageError = null;
    window.gg.Value.saveValueType();
    window.gg.App.Account.Save();
    state.flushSaves();
    if (state.storageError) throw new Error('已在本次游戏生效，但本机存档写入失败，请允许浏览器存储后重试');
  }
  function emit(name, ...args) {window.rd.Event.emit(classes.GameEvents[name], ...args);}
  sandbox.listSkills = () => {
    requireReady();
    return window.tableMgr.get(classes.SkillData).items.map(item => ({
      ...item.entry, text:item.i18nText || item.entry.text
    })).filter(skill => skill.type === 1 || skill.type === 2).sort((a,b) => a.value - b.value);
  };
  function skill(id) {return window.gg.App.DbShopData.getSkillData(id);}
  function normalize(loadout, strict = false) {
    const result = {}, used = new Set();
    for (const [kind, count] of Object.entries(limits)) {
      const ids = loadout?.[kind];
      if (strict && (!Array.isArray(ids) || ids.length !== count)) throw new Error('技能槽位数量不正确');
      result[kind] = Array.from({length:count}, (_,index) => {
        const id = Array.isArray(ids) ? ids[index] ?? 0 : 0;
        if (id === 0) return 0;
        const data = Number.isInteger(id) && id > 0 ? skill(id) : null;
        if (!data || data.type !== (kind === 'active' ? 1 : 2) || data.passive?.game || used.has(id)) {
          if (strict) throw new Error('请选择对应类型的技能，且不要重复装备；即时被动技能请直接使用');
          return 0;
        }
        used.add(id);
        return id;
      });
    }
    return result;
  }
  function apply(loadout) {
    const account = window.gg.App.Account, keys = classes.DbKeyEnum;
    account.saveValueByKey(keys.activeSkill, [...loadout.active, -1, -1, -1, -1]);
    account.saveValueByKey(keys.passiveSkill, [...loadout.passive]);
    emit('LUCK_SHOP_SKILL_CHANGED');
  }
  function restore() {
    const saved = window.gg.App.Account.getValueByKey(profileKey);
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) apply(normalize(saved));
  }
  sandbox.getLoadout = () => {
    requireReady();
    const db = window.gg.App.DbShopData;
    return normalize({active:db.activeSkill.slice(0,2), passive:db.passiveSkill.slice(0,6)});
  };
  sandbox.saveLoadout = loadout => {
    requireHome();
    const selected = normalize(loadout, true); // Validate the WHOLE draft before changing any save.
    window.gg.App.Account.saveValueByKey(profileKey, selected);
    apply(selected);
    persist();
    return selected;
  };
  sandbox.useInstantSkill = id => {
    requireHome();
    const data = skill(id);
    if (data?.type !== 2 || !data.passive?.game?.length) throw new Error('不是即时被动技能');
    window.gg.Value.update(data.passive.game.map(value => ({...value})));
    for (const value of data.passive.game) emit('FORCE_UPDATE_PROP', value.valueType);
    emit('FLY_ANIM_FINISH');
    persist();
  };
  function topUp(service, id) {
    const delta = Math.max(0, sandbox.maxResources - service.getCount(id));
    if (delta) service.update([{valueType:id, count:delta}]);
  }
  function fillBattleFood() {
    // Food belongs to the player's per-battle service, NOT gg.Value or the AI.
    const game = window.gg.Game;
    if (game?._isInit && game._inGame && game.player?.bagMgr?.uow) {
      topUp(game.player.service, state.ValueType.refreshCoin);
    }
  }
  sandbox.refillResources = () => {
    requireReady();
    const V = state.ValueType, values = window.gg.Value, db = window.gg.App.DbSoldier;
    const ids = ['coin','refreshCoin','diamond','adFreeTicket','energy','adFreeTicketBox','people'].map(key => V[key]);
    // The remaining non-currency consumable in this build is the unlock card.
    for (const item of window.tableMgr.get(classes.ValueTypeData).items) {
      if (!item.entry.isReplace && /解锁卡$/.test(item.entry.text || '')) ids.push(item.entry.value);
    }
    for (const id of ids) topUp(values, id);
    for (const weapon of db.getAllWeaponData()) {
      const delta = Math.max(0, sandbox.maxResources - db.getWeaponCount(weapon.value));
      if (delta) db.addWeapon(weapon.value, delta);
      // The original observer automatically converts full sets of fragments
      // into weapons. Fill the real bag directly, preserving existing fragments.
    }
    fillBattleFood();
    for (const id of ids) emit('FORCE_UPDATE_PROP', id);
    emit('FLY_ANIM_FINISH');
    persist();
    return {resources:ids.length, weapons:db.getAllWeaponData().length};
  };

  function updateDescriptions() {
    for (const rows of Object.values(slots)) {
      const selected = rows.map(row => Number(row.select.value)).filter(Boolean);
      for (const row of rows) {
        const id = Number(row.select.value), data = id ? skill(id) : null;
        row.description.textContent = data?.desc || '空槽位，可在此选择任意技能。';
        for (const option of row.select.options) option.disabled = Number(option.value) !== id && selected.includes(Number(option.value));
      }
    }
  }
  function render(loadout) {
    const skills = sandbox.listSkills();
    for (const [kind, count] of Object.entries(limits)) {
      const root = document.getElementById(kind + '-skill-slots');
      root.replaceChildren(); slots[kind] = [];
      for (let index = 0; index < count; index++) {
        const row = document.createElement('div'), label = document.createElement('label');
        const select = document.createElement('select'), description = document.createElement('p');
        row.className = 'skill-slot'; select.id = `${kind}-skill-${index}`;
        label.htmlFor = select.id; label.textContent = `${kind === 'active' ? '主动' : '被动'}槽位 ${index + 1}`;
        description.id = select.id + '-description'; select.setAttribute('aria-describedby', description.id);
        select.add(new Option('不装备（空槽位）', '0'));
        for (const data of skills.filter(data => data.type === (kind === 'active' ? 1 : 2) && !data.passive?.game)) {
          select.add(new Option(data.text, String(data.value)));
        }
        select.value = String(loadout[kind][index]); select.onchange = updateDescriptions;
        row.append(label, select, description); root.append(row);
        slots[kind].push({select, description});
      }
    }
    const root = document.getElementById('instant-skills'); root.replaceChildren();
    const immediate = skills.filter(data => data.type === 2 && data.passive?.game?.length);
    if (immediate.length) {
      const text = document.createElement('p');
      text.textContent = '即时被动技能不占装备槽，点击直接免费生效：'; root.append(text);
      for (const data of immediate) {
        const button = document.createElement('button'); button.type = 'button';
        button.dataset.skillId = String(data.value); button.textContent = data.text + ' · 免费使用';
        button.title = data.desc || '';
        button.onclick = () => {
          try {sandbox.useInstantSkill(data.value); skillStatus.textContent = data.text + '已免费使用：' + data.desc;}
          catch (error) {skillStatus.textContent = error.message;}
        };
        root.append(button);
      }
    }
    updateDescriptions();
  }
  toggle.onclick = () => {
    try {
      requireHome();
      if (dialog.open) return;
      render(sandbox.getLoadout()); skillStatus.textContent = '';
      const game = state.cc.game; wasPaused = game.isPaused();
      if (!wasPaused) game.pause();
      dialog.showModal();
      state.menuUI?.refresh();
    } catch (error) {resourceStatus.textContent = error.message;}
  };
  dialog.addEventListener('close', () => {
    if (!wasPaused && !document.getElementById('settings').open) state.cc?.game.resume();
  });
  document.getElementById('close-skills').onclick = () => dialog.close();
  document.getElementById('clear-skills').onclick = () => {
    for (const rows of Object.values(slots)) for (const row of rows) row.select.value = '0';
    updateDescriptions(); skillStatus.textContent = '已清空选择，点击保存后生效。';
  };
  form.onsubmit = event => {
    event.preventDefault();
    try {
      sandbox.saveLoadout(Object.fromEntries(Object.entries(slots).map(([kind, rows]) => [kind, rows.map(row => Number(row.select.value))])));
      skillStatus.textContent = '技能配置已免费保存，下场战斗生效。';
    } catch (error) {skillStatus.textContent = error.message;}
  };
  fillButton.onclick = () => {
    try {
      const result = sandbox.refillResources();
      resourceStatus.textContent = `已刷满 ${result.resources} 类资源和全部 ${result.weapons} 种武器，并保存到本机。包子在当前及后续主玩法战斗中生效。`;
    } catch (error) {resourceStatus.textContent = error.message;}
  };
  sandbox.initialize = () => {
    sandbox.ready = true;
    restore(); fillButton.disabled = false;
    resourceStatus.textContent = '可一键补满本机资源，不影响原有关卡进度。';
  };
  sandbox.patchExport = (module, value, key) => {
    const name = module.split('/').pop().replace('.ts', '');
    if (['SkillData','ValueTypeData','DbKeyEnum','GameEvents'].includes(name) && key === name) classes[name] = value;
    if (typeof value !== 'function' || patched.has(value)) return;
    const p = value.prototype;
    if (name === 'HomeUI' && key === name) {
      const show = p.show, disable = p._onDisabled;
      p.show = function(...args) {
        const result = show.apply(this,args); home = this;
        state.menuUI?.setHome(this); return result;
      };
      p._onDisabled = function(...args) {
        if (home === this) {home = null; state.menuUI?.setHome(null); if (dialog.open) dialog.close();}
        return disable.apply(this,args);
      };
      patched.add(value);
    }
    if (name === 'DbShopData' && key === name) {
      const reset = p.resetDailySkill;
      p.resetDailySkill = function(...args) {
        const result = reset.apply(this,args);
        if (sandbox.ready) restore(); return result;
      };
      patched.add(value);
    }
    if (name === 'PlayerBagMgr' && key === name) {
      const init = p.init;
      p.init = function(...args) {
        const result = init.apply(this,args);
        // The original per-battle food starts at 1. Bring in the opt-in saved
        // stock only after its normal setup, without changing untouched saves.
        const id = state.ValueType.refreshCoin, saved = window.gg.Value.getCount(id);
        if (saved > 0 && this.uow?.isPlayer) {
          const delta = Math.max(0, saved - this.uow.service.getCount(id));
          if (delta) this.uow.service.update([{valueType:id, count:delta}]);
        }
        return result;
      };
      patched.add(value);
    }
  };
})();
