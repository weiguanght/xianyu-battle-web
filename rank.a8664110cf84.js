/* Opt-in player/opponent ranks. Keep original settlement, records and AI
 * profile generation; random matching remains the default for old saves. */
(() => {
  const state = window.__offline;
  const rank = state.rank = {ready:false};
  const classes = {}, patched = new WeakSet();
  // A boolean inside Account travels with export/import/reset. Do NOT restore
  // a selected rank each game: normal wins/losses must still change it.
  const selectionKey = 'DbOfflineRankSelection';
  const opponentKey = 'DbOfflineOpponentRank'; // 0/missing: original random matching.
  const dialog = document.getElementById('rank-dialog');
  const select = document.getElementById('rank-select');
  const opponentSelect = document.getElementById('opponent-rank-select');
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
    return window.gg?.App?.Account?.getValueByKey(selectionKey) === true || configuredOpponentRank() > 0;
  }
  function configuredOpponentRank() {
    const id = window.gg?.App?.Account?.getValueByKey(opponentKey);
    return rank.ready && Number.isInteger(id) && id > 0 && window.gg.App.DbRank.getRankLvData(id) ? id : 0;
  }
  function validateRank(id, opponent = false) {
    if (opponent && id === 0) return;
    if (!Number.isInteger(id) || !rank.listRanks().some(data => data.value === id)) {
      throw new Error(opponent ? '请选择有效对方段位或随机匹配' : '请选择有效段位');
    }
  }
  function invalidateMatch() {
    window.gg.App.GuideMgr.resetGuideFirstMapData();
    // Reset a cached homepage preview, not a battle already in progress.
    window.gg.App.GameMatchMgr._aiProfile = null;
    classes.AiMatchBuilder?.reset();
  }
  function persist() {
    state.storageError = null;
    window.gg.Value.saveValueType();
    window.gg.App.Account.Save();
    state.flushSaves();
    if (state.storageError) throw new Error('段位设置已生效，但本机存档写入失败，请允许浏览器存储后重试');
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
  function applyPlayerRank(id) {
    const V = state.ValueType, current = rank.getCurrent();
    const stars = id === current.value ? current.stars : 0;
    // Do not call DbRank._saveRank: it also rewrites historical best records.
    window.gg.Value.update([{valueType:V.rankLv,count:id},{valueType:V.ranStar,count:stars}], 'offlineRankSelection', true);
    window.gg.App.Account.saveValueByKey(selectionKey, true);
    window.rd.Event.emit(classes.GameEvents.RANK_DATA_UPDATE);
    return {value:id,stars};
  }
  rank.selectRank = id => {
    requireHome(); validateRank(id);
    const result = applyPlayerRank(id);
    invalidateMatch(); persist(); return result;
  };
  rank.getOpponentRank = () => {requireReady(); return configuredOpponentRank();};
  rank.selectOpponentRank = id => {
    requireHome(); validateRank(id, true);
    // Do not modify player rank, stars, history, skill loadout or currencies.
    window.gg.App.Account.saveValueByKey(opponentKey, id);
    invalidateMatch(); persist(); return id;
  };
  rank.saveMatchSettings = settings => {
    requireHome();
    // Validate both drafts before any write: an invalid opponent cannot reset
    // player stars or partially save the other half of the form.
    validateRank(settings?.playerRank); validateRank(settings?.opponentRank, true);
    const result = applyPlayerRank(settings.playerRank);
    window.gg.App.Account.saveValueByKey(opponentKey, settings.opponentRank);
    invalidateMatch(); persist(); return {...result,opponentRank:settings.opponentRank};
  };
  function updateDescription() {
    const data = rank.listRanks().find(data => data.value === Number(select.value));
    document.getElementById('rank-description').textContent = data
      ? `${data.text} · 对局时长 ${data.initialChallengeTime} 秒 · ${data.star == null ? '最高段位，继续积星' : '每段 ' + data.star + ' 星'}` : '';
    const opponent = rank.listRanks().find(data => data.value === Number(opponentSelect.value));
    document.getElementById('opponent-rank-description').textContent = opponent
      ? `对方固定为${opponent.text}，采用该段位原 AI 策略、武器和技能配置；武器和技能组合仍随机。地图及对局时长仍按我方段位。`
      : '保持原匹配规则：对方段位按我方段位约 ±10% 随机浮动。';
  }
  function updateCurrent() {
    const current = rank.getCurrent(), data = rank.listRanks().find(data => data.value === current.value);
    document.getElementById('rank-current').textContent = `当前段位：${data?.text || current.value} · ${current.stars} 星`;
    const opponent = rank.listRanks().find(data => data.value === rank.getOpponentRank());
    document.getElementById('opponent-rank-current').textContent = '当前对方：' + (opponent ? opponent.text + '（固定）' : '随机匹配');
  }
  document.getElementById('rank-toggle').onclick = () => {
    try {
      requireHome();
      if (dialog.open) return;
      select.replaceChildren();
      opponentSelect.replaceChildren(); opponentSelect.add(new Option('随机匹配（原规则）', '0'));
      for (const data of rank.listRanks()) {
        select.add(new Option(data.text, String(data.value)));
        opponentSelect.add(new Option(data.text, String(data.value)));
      }
      select.value = String(rank.getCurrent().value);
      opponentSelect.value = String(rank.getOpponentRank());
      updateCurrent(); updateDescription(); status.textContent = '';
      wasPaused = state.cc.game.isPaused();
      if (!wasPaused) state.cc.game.pause();
      dialog.showModal(); state.menuUI.refresh();
    } catch (error) {status.textContent = error.message;}
  };
  select.onchange = updateDescription;
  opponentSelect.onchange = updateDescription;
  document.getElementById('rank-form').onsubmit = event => {
    event.preventDefault();
    try {
      rank.saveMatchSettings({playerRank:Number(select.value),opponentRank:Number(opponentSelect.value)}); updateCurrent();
      status.textContent = '双方段位设置已保存，下场主玩法生效。';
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
    if (name === 'GameMatchMgr' && key === name) {
      const original = p._getAiRankLv;
      p._getAiRankLv = function(...args) {
        return configuredOpponentRank() || original.apply(this,args);
      };
      patched.add(value);
    }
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
