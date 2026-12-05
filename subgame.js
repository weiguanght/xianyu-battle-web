/* Reliable lifecycle for the ORIGINAL shooting game. No replacement gameplay,
 * resolution change, scene polling, or media inspection. */
(() => {
  const state = window.__offline;
  const city = state.subgame = {status:'idle', completed:0, total:0,
    idleTimeoutMs:30000, assetTimeoutMs:12000, dependencies:{}, battle:{}};
  // The result screen's progress is kills / total enemies, NOT wave index.
  // Keep the user's three early-game regions intact. Once that kill checkpoint
  // is reached, compress subsequent HP growth; counts, attacks and rewards stay
  // original. This is per-battle state, never a saved or cumulative difficulty.
  const balance = city.balance = {growthExponent:0.8, startProgress:[0.25,0.15,0.70], plans:[]};
  const family = (plan, id) => plan.bossIds.has(id) ? 'boss' : 'minion';
  function configureBalance(levels) {
    balance.plans = levels.map((level, index) => {
      const total = level.waves.reduce((n, wave) => n + wave.count, 0);
      const plan = {total, startProgress:balance.startProgress[index],
        startKills:Math.ceil(total * balance.startProgress[index]),
        bossIds:new Set(level.waves.filter(wave => wave.count === 1).map(wave => wave.monsterId)),
        anchors:{minion:1,boss:1}};
      let passed = 0;
      for (const wave of level.waves) {
        passed += wave.count;
        // Use the last fully protected waves as HP anchors; including the
        // already-too-hard checkpoint wave would preserve its health spike.
        if (passed <= total * plan.startProgress) {
          const kind = family(plan, wave.monsterId);
          plan.anchors[kind] = Math.max(plan.anchors[kind], wave.hp);
        }
      }
      return plan;
    });
  }
  balance.enemyHp = (levelIndex, monsterId, originalHp) => {
    const plan = balance.plans[levelIndex];
    if (!plan || !Number.isFinite(originalHp) || originalHp <= 0) return originalHp;
    const base = plan.anchors[family(plan, monsterId)];
    if (originalHp <= base) return originalHp;
    return Math.min(originalHp, Math.max(1, Math.round(base * Math.pow(originalHp / base, balance.growthExponent))));
  };
  function activateBalance(flow) {
    const plan = balance.plans[flow.levelIdx];
    if (flow.__webHpBalanceActive || !plan || flow.monstersKilled < plan.startKills) return;
    flow.__webHpBalanceActive = true;
    // Some enemies have already spawned before the checkpoint is reached.
    // Update these ONCE, preserving damage percentage, never healing, granting
    // free kills, or repeatedly scanning combat objects on a timer.
    for (const monster of flow.monsters) {
      if (monster.dead || monster.hp <= 0) continue;
      const previousMax = monster.maxHp;
      const nextMax = balance.enemyHp(flow.levelIdx, monster.id, previousMax);
      if (nextMax < previousMax) {
        monster.hp = Math.min(monster.hp, Math.max(1, Math.ceil(nextMax * monster.hp / previousMax)));
        monster.maxHp = nextMax;
      }
    }
  }
  const overlay = document.getElementById('city-loading');
  const title = document.getElementById('city-loading-title');
  const detail = document.getElementById('city-loading-detail');
  const retry = document.getElementById('city-retry');
  const pendingBundles = new Map(), pendingAssets = new Map();
  let current, mainCanvas, gameCanvas;
  function cancelled() {return Object.assign(new Error('已取消加载'), {cancelled:true});}
  function check(token) {if (token?.cancelled) throw cancelled();}
  function touch(token, path) {
    if (!token || token !== current || token.cancelled || city.status !== 'loading') return;
    token.lastProgress = Date.now();
    token.path = path;
    detail.textContent = `资源 ${city.completed}/${city.total || '…'} · ${path}`;
  }
  function bounded(promise, milliseconds, path, token) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('资源加载超时：' + path)), milliseconds);
      promise.then(value => {clearTimeout(timer); try {check(token); resolve(value);} catch (error) {reject(error);}},
        error => {clearTimeout(timer); reject(error);});
    });
  }
  function cleanCanvas() {
    if (gameCanvas) {
      gameCanvas.active = false;
      // Cocos destroys nodes at the end of a frame. Detach NOW so a synchronous
      // showDialog/cc.find('Canvas') cannot attach Home to the dying city Canvas.
      gameCanvas.removeFromParent();
      gameCanvas.destroy();
      gameCanvas = null;
    }
    window.__game = null;
    // A failed/cancelled load must never leave either loading mask active.
    const fade = window.SubGameMgr?.fadeInOutMgr;
    fade?._fadeOut();
    window.rd?.UI?.hideDialog('loading:prefabs/loadingUI');
  }
  function showHome() {
    if (mainCanvas && state.cc.isValid(mainCanvas)) mainCanvas.active = true;
    const C = city.dependencies.Constants;
    if (!C || !window.rd) return;
    rd.UI.showDialog(C.UI_DIALOG_NAME.HOME);
    rd.Event.emit(C.EVENT_TYPE.BACK_TO_HOME);
    rd.Event.emit(city.dependencies.GameEvents.FLY_ANIM_FINISH);
  }
  function stop(token) {
    if (token) {token.cancelled = true; clearInterval(token.watchdog); token.cancel?.(cancelled());}
    window.rd?.Audio?.stopMusic();
    cleanCanvas();
  }
  function fail(token, error) {
    if (token !== current || token.cancelled) return;
    stop(token);
    city.status = 'error';
    city.error = String(error.message || error);
    title.textContent = '守城池加载失败';
    detail.textContent = `${city.error}\n请检查网络后重试；本机存档不会被清除。`;
    retry.hidden = false;
    overlay.hidden = false;
    showHome();
    console.warn('[守城池加载]', city.error);
  }
  async function prewarm(entry) {
    const U = city.dependencies.Util, B = city.battle;
    const tasks = [];
    const add = (method, path) => tasks.push(() => U[method]('subGameShoot', path));
    for (const path of ['battle_scene/battle_scene','battle_ui/battle_ui','float_damage/float_damage',
      'prefab/soldier','prefab/buffDizzy','prefab/subgameDieEff','prefab/subgameHpbar',
      'prefab/monster_bullet','panel_result/panel_result']) add('loadPrefab', path);
    for (const id of new Set(Object.values(B.MONSTER_SPINE_IDS))) add('loadPrefab', 'prefab/' + id);
    const icons = new Set();
    for (const level of B.LEVELS) for (const item of level.leftReward.concat(level.rightReward)) {
      if (item.type === B.EItemType.Soldier) {
        if (item.soldierId === B.RANDOM_SOLDIER_ID) for (const id of Object.keys(B.SOLDIER_SKILLS)) icons.add('soldier_' + id);
        else if (item.soldierId) icons.add('soldier_' + item.soldierId);
      } else if (item.stat) icons.add('buff_' + item.stat);
    }
    for (const icon of icons) add('loadSpriteFrame', 'texture/' + icon);
    for (const box of [1,2]) add('loadSpriteFrame', 'texture/sub_box' + box);
    for (const sound of ['monsterHit','box_hit','box_open','get_buff']) add('loadAudioClip', 'sound/' + sound);
    for (const weapon of Object.values(B.MONSTER_WEAPON)) add('loadTexture', 'spine/weaponSlot/' + weapon);
    const map = B.LEVELS[entry._level - 1].mapId;
    for (const prefix of Object.values(B.MAP_SPRITE_PATHS)) add('loadSpriteFrame', prefix + map);
    city.total = tasks.length + 1;
    let next = 0;
    // Load independent assets in parallel, not dozens of sequential round trips.
    // Original assemble and all its binding/order/logic are left unchanged.
    await Promise.all(Array.from({length:6}, async () => {
      while (next < tasks.length) {check(entry.__webLoad); await tasks[next++]();}
    }));
  }
  city.patchExport = (module, value, key) => {
    if (module.endsWith('/Constants.ts') && key === 'Constants') city.dependencies.Constants = value;
    if (module.endsWith('/GameEvents.ts') && key === 'GameEvents') city.dependencies.GameEvents = value;
    if (module.endsWith('/BattleConfig.ts')) {
      city.battle[key] = value;
      if (key === 'LEVELS') configureBalance(value);
    }
    if (module.endsWith('/BattleFlow.ts') && key === 'BattleFlow') {
      const p = value.prototype, start = p.start, spawn = p._spawnMonster, damage = p._damageMonster;
      p.start = function(...args) {this.__webHpBalanceActive = false; return start.apply(this,args);};
      p._spawnMonster = function(id,lane,index,count,hp) {
        activateBalance(this);
        if (this.__webHpBalanceActive && hp != null) hp = balance.enemyHp(this.levelIdx,id,hp);
        return spawn.call(this,id,lane,index,count,hp);
      };
      p._damageMonster = function(...args) {
        const result = damage.apply(this,args);
        activateBalance(this);
        return result;
      };
    }
    if (module.endsWith('/Util.ts') && key === 'Util') {
      city.dependencies.Util = value;
      value.getBundle = function(name) {
        // Never retain a Bundle that assetManager has removed. Nor remove live
        // bundles during a transition: late callbacks then get broken native URLs.
        const manager = state.cc.assetManager, registered = manager.getBundle(name);
        if (registered) {this._bundles.set(name, registered); return Promise.resolve(registered);}
        this._bundles.delete(name);
        if (!pendingBundles.has(name)) {
          const load = new Promise((resolve, reject) => manager.loadBundle(name, (error, bundle) => error ? reject(error) : resolve(bundle)));
          const tracked = load.finally(() => {if (pendingBundles.get(name) === tracked) pendingBundles.delete(name);});
          pendingBundles.set(name, tracked);
        }
        return pendingBundles.get(name);
      };
      value.loadAsset = function(bundle, path, type) {
        const token = bundle === 'subGameShoot' && city.status === 'loading' ? current : null;
        const key = bundle + ':' + path;
        let load = pendingAssets.get(key);
        if (!load) {
          load = (async () => {
            for (let attempt = 0; ; attempt++) {
              try {
                const request = this.getBundle(bundle).then(b => new Promise((resolve, reject) => {
                  b.load(path, type, (error, asset) => error || !asset ? reject(error || new Error(key)) : resolve(asset));
                }));
                return await bounded(request, city.assetTimeoutMs, key);
              } catch (error) {
                if (attempt >= 1) {
                  pendingBundles.delete(bundle);
                  throw new Error('无法加载资源：' + key);
                }
              }
            }
          })().finally(() => pendingAssets.delete(key));
          pendingAssets.set(key, load);
        }
        return load.then(asset => {
          check(token);
          if (token && !token.loaded.has(key)) {
            token.loaded.add(key); city.completed++; touch(token, path);
          }
          return asset;
        }, error => {
          check(token);
          // Prefabs are structural: continuing with null causes an unhandled
          // instantiate error and the old everlasting "正在加载中" screen.
          if (token && type === state.cc.Prefab) throw error;
          console.warn('[Util]', error.message);
          touch(token, path);
          return null; // Preserve the original optional audio/texture fallback.
        });
      };
    }
    if (module.endsWith('/GameEntry.ts') && key === 'GameEntry') {
      city.dependencies.GameEntry = value;
      const p = value.prototype, assemble = p.assemble;
      p.assemble = function() {
        if (!this.__webAssemble) this.__webAssemble = (async () => {
          check(this.__webLoad);
          await prewarm(this);
          check(this.__webLoad);
          await assemble.call(this);
          check(this.__webLoad);
        })();
        return this.__webAssemble;
      };
      p.onLoad = function() {this.assemble().catch(error => fail(this.__webLoad, error));};
    }
  };
  city.installManager = manager => {
    // The old manager hides the main canvas, removes dependency bundles, then
    // ignores GameEntry's async startup. Use a cancellable transition instead.
    manager.fadeInOutMgr.fadeOut = function() {this._fadeOut(); return Promise.resolve();};
    manager.createSubGame = (bundle, level = 1) => {
      if (city.status === 'loading') return current.promise;
      if (gameCanvas) return Promise.resolve();
      const token = current = {bundle, level, loaded:new Set(), lastProgress:Date.now()};
      city.status = 'loading'; city.completed = 0; city.total = 0; city.error = null;
      window.__game = null;
      title.textContent = `正在加载守城池第 ${level} 关…`;
      detail.textContent = '准备本地资源…'; retry.hidden = true; overlay.hidden = false;
      mainCanvas = state.cc.find('Canvas');
      if (mainCanvas) mainCanvas.active = false;
      rd.Audio.stopMusic();
      const cancel = new Promise((resolve, reject) => {token.cancel = reject;});
      token.watchdog = setInterval(() => {
        if (Date.now() - token.lastProgress > city.idleTimeoutMs) fail(token, new Error('加载长时间无进展：' + (token.path || '资源包')));
      }, 1000);
      const load = (async () => {
        if (bundle !== 'subGameShoot' || !Number.isInteger(level) || level < 1 || level > 3) throw new Error('无效关卡');
        await bounded(state.loadScript('subgame-data.js'), city.assetTimeoutMs, '守城池资源索引', token);
        touch(token, '资源索引');
        const prefab = await city.dependencies.Util.loadPrefab(bundle, 'prefab/Canvas');
        check(token);
        const node = gameCanvas = state.cc.instantiate(prefab);
        node.active = false;
        const entry = node.getComponent('GameEntry') || node.addComponent(city.dependencies.GameEntry);
        entry.__webLoad = token;
        entry.init(level);
        state.cc.director.getScene().insertChild(node, 0);
        node.active = true;
        await entry.assemble();
        check(token);
        clearInterval(token.watchdog);
        city.status = 'ready'; overlay.hidden = true;
      })();
      // The original button doesn't await its manager. Always catch here.
      token.promise = Promise.race([load, cancel]).catch(error => {
        if (!error.cancelled) fail(token, error);
      });
      return token.promise;
    };
    manager.destroySubGame = () => {
      stop(current); city.status = 'idle'; overlay.hidden = true;
      showHome();
      return Promise.resolve();
    };
  };
  retry.onclick = () => window.SubGameMgr.createSubGame(current.bundle, current.level);
  document.getElementById('city-back').onclick = () => window.SubGameMgr.destroySubGame();
})();
