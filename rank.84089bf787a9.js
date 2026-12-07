/* Opt-in rank selection, not a fixed-rank battle mode. Keep the original
 * matching, rank tables, settlement and records; only replace current rank. */
(() => {
  const state = window.__offline;
  const rank = state.rank = {ready:false};
  const classes = {}, patched = new WeakSet();
  // A boolean inside Account travels with export/import/reset. Do NOT restore
  // a selected rank each game: normal wins/losses must still change it.
  const selectionKey = 'DbOfflineRankSelection';
  const dialog = document.getElementById('rank-dialog');
  const select = document.getElementById('rank-select');
  const status = document.getElementById('rank-status');
  let wasPaused = false;

  function requireReady() {
    if (!rank.ready || !window.gg?.App?.Account?.isInit || state.suspendSave) {
      throw new Error('请等待游戏加载完成后再操作');
    }
  }
  function requireHome() {
    requireReady();
    if (!state.menuUI?.isHome()) throw new Error('请返回首页选择段位，不能修改当前战斗');
  }
  function manuallySelected() {
    return window.gg?.App?.Account?.getValueByKey(selectionKey) === true;
  }
  rank.listRanks = () => {
    requireReady();
    const db = window.gg.App.DbRank;
    return Array.from({length:db.maxRankLv}, (_,index) => db.getRankLvData(index + 1))
      .filter(Boolean).map(data => ({value:data.value,text:data.text,star:data.star ?? null,
        initialChallengeTime:data.initialChallengeTime}));
  };
  rank.getCurrent = () => {
    requireReady();
    return {value:window.gg.Value.getCount(state.ValueType.rankLv) || 1,
      stars:window.gg.Value.getCount(state.ValueType.ranStar)};
  };
  rank.selectRank = id => {
    requireHome();
    if (!Number.isInteger(id) || !rank.listRanks().some(data => data.value === id)) {
      throw new Error('请选择有效段位');
    }
    const V = state.ValueType, current = rank.getCurrent();
    const stars = id === current.value ? current.stars : 0;
    // Do not call DbRank._saveRank: it also rewrites historical best records.
    window.gg.Value.update([{valueType:V.rankLv,count:id},{valueType:V.ranStar,count:stars}], 'offlineRankSelection', true);
    window.gg.App.Account.saveValueByKey(selectionKey, true);
    window.gg.App.GuideMgr.resetGuideFirstMapData();
    // A cached preview may have been requested on the homepage. Invalidate it
    // without touching the original matchmaking animation or random AI range.
    window.gg.App.GameMatchMgr._aiProfile = null;
    classes.AiMatchBuilder?.reset();
    window.rd.Event.emit(classes.GameEvents.RANK_DATA_UPDATE);
    state.storageError = null;
    window.gg.Value.saveValueType();
    window.gg.App.Account.Save();
    state.flushSaves();
    if (state.storageError) throw new Error('段位已生效，但本机存档写入失败，请允许浏览器存储后重试');
    return {value:id,stars};
  };
  function updateDescription() {
    const data = rank.listRanks().find(data => data.value === Number(select.value));
    document.getElementById('rank-description').textContent = data
      ? `${data.text} · 对局时长 ${data.initialChallengeTime} 秒 · ${data.star == null ? '最高段位，继续积星' : '每段 ' + data.star + ' 星'}` : '';
  }
  function updateCurrent() {
    const current = rank.getCurrent(), data = rank.listRanks().find(data => data.value === current.value);
    document.getElementById('rank-current').textContent = `当前段位：${data?.text || current.value} · ${current.stars} 星`;
  }
  document.getElementById('rank-toggle').onclick = () => {
    try {
      requireHome();
      if (dialog.open) return;
      select.replaceChildren();
      for (const data of rank.listRanks()) select.add(new Option(data.text, String(data.value)));
      select.value = String(rank.getCurrent().value);
      updateCurrent(); updateDescription(); status.textContent = '';
      wasPaused = state.cc.game.isPaused();
      if (!wasPaused) state.cc.game.pause();
      dialog.showModal(); state.menuUI.refresh();
    } catch (error) {status.textContent = error.message;}
  };
  select.onchange = updateDescription;
  document.getElementById('rank-form').onsubmit = event => {
    event.preventDefault();
    try {
      rank.selectRank(Number(select.value)); updateCurrent();
      status.textContent = '段位已保存，下场主玩法生效。';
    } catch (error) {status.textContent = error.message;}
  };
  rank.close = () => {if (dialog.open) dialog.close();};
  document.getElementById('close-rank').onclick = rank.close;
  dialog.addEventListener('close', () => {
    if (!wasPaused && !document.getElementById('settings').open && !document.getElementById('skills-dialog').open) state.cc?.game.resume();
  });
  rank.initialize = () => {rank.ready = true; state.menuUI?.requestRefresh();};
  rank.patchExport = (module, value, key) => {
    const name = module.split('/').pop().replace('.ts', '');
    if (['GameEvents','AiMatchBuilder'].includes(name) && key === name) classes[name] = value;
    if (typeof value !== 'function' || patched.has(value)) return;
    const p = value.prototype;
    if (name === 'GuideMgr' && key === name) {
      const original = p.isGuideLevel;
      p.isGuideLevel = function(...args) {return manuallySelected() ? false : original.apply(this,args);};
      patched.add(value);
    }
    if (name === 'GameData' && key === name) {
      const original = p._getRoundTime;
      p._getRoundTime = function(...args) {
        if (manuallySelected()) {
          const data = window.gg.App.DbRank.getRankLvData(window.gg.Value.getCount(state.ValueType.rankLv));
          if (data?.initialChallengeTime > 0) return data.initialChallengeTime;
        }
        return original.apply(this,args);
      };
      patched.add(value);
    }
  };
})();
