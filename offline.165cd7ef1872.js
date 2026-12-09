/* Replace platform, ads, analytics and cloud storage at the module boundary.
 * Gameplay, prefabs, maps, soldier logic and textures remain the original build.
 */
(() => {
  const noop = () => {};
  const yes = () => true;
  const no = () => false;
  const resolved = () => Promise.resolve();
  const state = window.__offline = {started: false, patches: [], rewards: 0, cc: null};
  const pendingSaves = new Map(), previousSaves = new Map();
  let saveTimer;
  state.flushSaves = () => {
    clearTimeout(saveTimer); saveTimer = null;
    if (state.suspendSave) {pendingSaves.clear(); return;}
    for (const [key, data] of pendingSaves) {
      try {
        const text = JSON.stringify(data);
        if (previousSaves.get(key) !== text) {localStorage.setItem(key, text); previousSaves.set(key, text);}
      } catch (error) {console.warn('本机存档写入失败', error); state.storageError = String(error);}
    }
    pendingSaves.clear();
  };
  window.platParam = {
    tag: true, appid: "offline", openid: "local-player", platformType: -1,
    name: "none", atomSdkOpen: false, serverOpen: false, mustOpenid: false,
    versionName: "1.0.0", version_name: "1.0.0", packageTime: "offline",
    kbGameId: 2, systemLan: "0", ipUrl: ["./"], audioUrl: "./assets/audio/",
    baseResUrl: "./", native_id: [], game_portal_id: "", ttPlat: 0,
    showAge: false, showHealthNotice: false, showAuthorInf: false,
    heyGame: {gameType: 1, gameName: "咸鱼要战斗", configName: "jwdyx", icon: "",
      appid: 0, authorName: "", authorCode: "", publishing: ""}
  };
  function reward(callback) {
    state.rewards++;
    if (typeof callback === "function") callback(true);
    else if (callback) (callback.success || callback.onSuccess || noop)(true);
  }
  function patch(module, value, exportName) {
    if (!module.endsWith('.ts')) return value;
    state.playSpeed?.patchExport(module, value, exportName);
    state.subgame?.patchExport(module, value, exportName);
    state.sandbox?.patchExport(module, value, exportName);
    state.rank?.patchExport(module, value, exportName);
    state.cheats?.patchExport(module, value, exportName);
    state.trash?.patchExport(module, value, exportName);
    state.menuUI?.patchExport(module, value, exportName);
    if (!value || (typeof value !== "object" && typeof value !== "function")) return value;
    const p = typeof value === "function" ? value.prototype : value;
    const name = module.split("/").pop();
    if (name === 'ValueType.ts' && exportName === 'ValueType') state.ValueType = value;
    if (name === 'GameEnum.ts' && exportName === 'RankType') state.RankType = value;
    if (name === 'SoldierEnum.ts' && exportName === 'SoldierType') state.SoldierType = value;
    if (!p) return value;
    if (name === "atomSdk.ts") {
      Object.assign(p, {init: resolved, report: noop, customReport: noop,
        customInvestmentReport: noop, queueToSend: noop, send: noop,
        request: resolved, getOpenId: resolved});
      // init normally assigns this._platParam; retain it without performing login.
      p.init = function() { this._platParam = window.platParam; return Promise.resolve(); };
    }
    if (name === "RDPlatform.ts" || name === "RDPCPlatform.ts") {
      Object.assign(p, {loginGame: resolved, getBJTime: resolved, initAD: noop,
        initBanner: noop, initVideo: noop, initNative: noop, initCustomAd: noop,
        initIntertitalAd: noop, isShowPrivacy: no, isShowNativeAd: no,
        isShowNativeSplash: no, isMoreGameBtn: no, isShareGameBtn: no,
        isAddDeskBtn: no, isShowCDKey: no, isShowContact: no,
        isGameToGame: no, isCanJumpSidebar: no, reportScene: noop,
        _showVideo: reward, _showIntertitalAd: noop, _showBannerAd: noop,
        _gotoMiniGameByAppid: noop, updateUserInfo: resolved});
      p.initFront = function() {this._systemInfo = wx.getSystemInfoSync();};
      p._pay = function(options) {options?.callback?.fail?.({message:'单机版不提供付费功能'});};
    }
    if (name === "AppManager.ts") {
      const init = p.initLocalData;
      if (init) p.initLocalData = async function(...args) {
        await init.apply(this,args);
        const V = state.ValueType;
        for (const key of ['permanentAdFree','speedUpIsFree']) {
          if (V?.[key] != null) gg.Value.update([{valueType:V[key],count:1-gg.Value.getCount(V[key])}]);
        }
        state.sandbox?.initialize();
        state.rank?.initialize();
        state.cheats?.initialize();
        state.trash?.initialize();
      };
      p.useAdFreeTicket = p.useAdFreeTicketOut = function(info, callback) { reward(callback); };
      p.checkPermanentAdFree = function(callback) { if (callback) reward(callback); return true; };
    }
    if (name === "AdsManager.ts") {
      const methods = typeof value === 'function' ? p : Object.getPrototypeOf(value);
      if (methods && methods !== Object.prototype) for (const key of Object.getOwnPropertyNames(methods)) {
        if (key !== 'constructor' && typeof Object.getOwnPropertyDescriptor(methods,key).value === 'function') p[key] = noop;
      }
      p.showRewardAd = reward;
    }
    if (name === "RDStatisticsManager.ts") {
      const methods = typeof value === 'function' ? p : Object.getPrototypeOf(value);
      if (methods && methods !== Object.prototype) for (const key of Object.getOwnPropertyNames(methods)) {
        if (key !== "constructor" && typeof Object.getOwnPropertyDescriptor(methods,key).value === "function") p[key] = noop;
      }
    }
    if (name === "AppBase.ts") p.addAdLayer = noop;
    if (name === 'UIManager.ts' && p._handleDialog) {
      const show = p._handleDialog;
      p._handleDialog = function(node, ...args) {
        const result = show.call(this, node, ...args);
        state.cleanUI(node);
        return result;
      };
    }
    // Keep original AI profile generation and transition, but not the fake
    // three-second online matchmaking delay in this entirely local game.
    if (name === 'GameMatchMgr.ts') p._waitMinShowTime = resolved;
    if (name === 'SoldierBase.ts' && p.resetData) {
      const reset = p.resetData;
      p.resetData = function(...args) {
        const sk = this._ani, modes = state.cc.sp.AnimationCacheMode;
        // Regular units have no weapon texture overrides or bone sockets. Give
        // each one its OWN animation cache: shared caches would mix side skins.
        // Heroes, socket attachments and debug skeletons keep the original mode.
        const eligible = this.data?.type === state.SoldierType.soldier && sk?.skeletonData
          && !sk.sockets?.length && !sk.debugBones && !sk.debugSlots && !sk.debugMesh;
        if (eligible && sk._cacheMode === modes.REALTIME) {
          sk.__webOriginalCacheMode = sk._cacheMode;
          sk.setAnimationCacheMode(modes.PRIVATE_CACHE);
          const setSkin = sk.__webSetSkin ||= sk.setSkin;
          sk.setSkin = function(skin) {
            if (this._cacheMode === modes.PRIVATE_CACHE && this.__webSkinData === this.skeletonData && this._skinName === skin) return;
            this.__webSkinData = this.skeletonData;
            const result = setSkin.call(this, skin);
            // Cocos changes only the current cached clip's skin. A pooled unit
            // promoted to another skin must also update its previously cached
            // walk/attack clips before those invalidated frames are rebuilt.
            if (this._cacheMode === modes.PRIVATE_CACHE) {
              for (const cache of Object.values(this._skeletonInfo?.animationsCache || {})) {
                if (cache !== this._animCache) cache.setSkin(skin);
              }
            }
            return result;
          };
        } else if (!eligible && sk?.__webOriginalCacheMode != null) {
          sk.setAnimationCacheMode(sk.__webOriginalCacheMode);
        }
        return reset.apply(this, args);
      };
    }
    if (name === "OptionsManager.ts") {
      p.init = function() { this.platNameConfig = {NoAdsOpen: "1", useFreeADTimes: 999999, emailOpen: '0', subGameOpenShootDefence: '1'}; return Promise.resolve(); };
    }
    if (name === "IDataModel.ts") {
      p._loadStorage = function() {
        try { this._dLocalData = JSON.parse(localStorage.getItem("offline:model:" + this.GameModelName) || "{}"); }
        catch { this._dLocalData = {}; }
        if (!this._dLocalData || typeof this._dLocalData !== "object" || Array.isArray(this._dLocalData)) this._dLocalData = {};
        if (!Object.keys(this._dLocalData).length) this.initData();
        // Some original startup components read gg.Value before Account.init.
        // Discard that provisional entry now that the actual save is loaded.
        if (this.modelName === 'JourneyWest' && window.gg?.Value) gg.Value._entry = null;
        return Promise.resolve();
      };
      p.Save = function(clear = false) {
        if (state.suspendSave) return;
        pendingSaves.set('offline:model:' + this.GameModelName, clear ? {} : this._dLocalData);
        // A short bounded batch: never continuously postpone writes. Lifecycle
        // events and save export explicitly flush synchronously before leaving.
        if (!saveTimer) saveTimer = setTimeout(state.flushSaves, 150);
      };
      p.clearAll = function() { this._dLocalData = {}; this.Save(); };
      p.pushData = noop;
    }
    if (name === 'ValueServiceManager.ts' && p.update) {
      const update = p.update;
      const save = p.saveValueType;
      p.saveValueType = function(...args) {
        if (!window.gg?.App?.Account?.isInit || !this._entry || state.suspendSave) return;
        // UI callbacks can nest value updates and clear the original dirty
        // flag mid-batch. Snapshot the fully committed entry, not that flag.
        this.dataIsChange = true;
        return save.apply(this,args);
      };
      p.update = function(...args) {
        const result = update.apply(this,args);
        // The original client batches value saves; persist committed local
        // progression immediately so a refresh never loses earned rewards.
        if (window.gg?.App?.Account?.isInit) this.saveValueType();
        return result;
      };
    }
    if (name === "HttpManager.ts") {
      p.post = function(url, data, callback) { if (callback) callback({code: -2, msg: "单机模式", data: {}}); };
      p.get = p.postSend = function(url, data, headers, callback) { if (callback) callback({code: -2, msg: "单机模式", data: {}}); };
      p.request = () => Promise.resolve({code: -2, msg: "单机模式", data: {}});
      p.loadUrl = function(url, callback) { callback?.(null); };
      p.download = function(url, path, params, refresh, callback) { callback?.('单机模式',null); };
    }
    if (name === 'PayManager.ts') Object.assign(p,{init:noop,rePay:noop});
    if (name === 'RDTTBuySDKManager.ts') {
      const methods = typeof value === 'function' ? p : Object.getPrototypeOf(value);
      if (methods && methods !== Object.prototype) for (const key of Object.getOwnPropertyNames(methods)) {
        if (key !== 'constructor' && typeof Object.getOwnPropertyDescriptor(methods,key).value === 'function') p[key] = noop;
      }
    }
    if (name === 'RankManager.ts') {
      p.getRankInfo = function(type = 0) {
        const V = state.ValueType;
        const arena = type === state.RankType?.arena;
        const score = arena ? gg.Value.getCount(V.todayWinCnt) : this.getCurRankScore();
        const entry = {userId:'local-player',nickname:'本机玩家',avatar:'',rank:1,
          score,secondScore:this.getCurRankScore(),rankType:type,area:'本机',
          extendParam:this.getCurAvatarID()+(arena?'|'+this.getCurRankScore():'')};
        return Promise.resolve({rank:[entry],myRank:entry,yesterdayRank:[]});
      };
      p.canSubmitRankData = no;
      p.submitScoreToRank = p.setRankArea = resolved;
    }
    state.patches.push(name);
    return value;
  }
  const originalRegister = System.register;
  System.register = function(name, deps, declare) {
    if (typeof name !== "string") return originalRegister.apply(this, arguments);
    return originalRegister.call(this, name, deps, function(exporter, context) {
      const declaration = declare(function(key, value) {
        if (typeof key === "string") return exporter(key, patch(name, value, key));
        for (const [k, v] of Object.entries(key)) patch(name, v, k);
        return exporter(key);
      }, context);
      if (name.endsWith('/SubGameMgr.ts')) {
        const execute = declaration.execute;
        declaration.execute = function(...args) {
          const result = execute.apply(this, args);
          state.subgame?.installManager(window.SubGameMgr);
          return result;
        };
      }
      return declaration;
    });
  };
  // Remove online/paid entry points and video icons, but retain the reward
  // buttons themselves: their existing handlers grant the reward locally.
  const hidden = new Set(['inviteBtn','subscribeBtn','cdKeyBtn','emailBtn','followBtn',
    'contactBtn','customerServiceBtn','moreGameBtn','addDeskBtn','sidebarBtn',
    'gameClubBtn','rechargeBtn','rechargeShopBtn','freeAdBtn','groupBtn',
    'shareVideoBtn','shareBtn','btnShare','btnFollow','btnContact','nativeAdRoot',
    'bannerAdRoot','btn_freeAd','btn_recharge','areaSelectBtn']);
  const isHidden = name => hidden.has(name) || /^(videoIcon|adIcon|iconVideo|iconAD|rvIcon|adLogo|videoLogo|videoTip|adTip)$/i.test(name);
  const localText = value => {
    const text = value == null ? '' : String(value);
    if (!text.includes('视频') && !text.includes('广告') && !text.includes('排行榜')) return text;
    return text.replace(/观看(?:视频|广告)|看视频|看广告/g,'免费领取').replace(/排行榜/g,'本机战绩');
  };
  state.uiCleanups = 0;
  state.cleanUI = node => {
    if (!node) return;
    state.uiCleanups++;
    const walk = n => {
      if (isHidden(n.name)) {n.active = false; return;}
      for (const child of n.children) walk(child);
    };
    walk(node);
  };
  state.installUI = cc => {
    // Text changes are handled at assignment and prefab activation, not by
    // rescanning labels. Numeric combat labels take the fast no-replacement path.
    const label = cc.Label.prototype;
    const string = Object.getOwnPropertyDescriptor(label, 'string');
    Object.defineProperty(label, 'string', {...string, set(value) {string.set.call(this, localText(value));}});
    const onEnable = label.onEnable;
    label.onEnable = function(...args) {this.string = this.string; return onEnable.apply(this, args);};
    // Do not let a reused UI reactivate an online/advertisement entry point.
    const active = Object.getOwnPropertyDescriptor(cc.Node.prototype, 'active');
    Object.defineProperty(cc.Node.prototype, 'active', {...active, set(value) {active.set.call(this, value && isHidden(this.name) ? false : value);}});
    cc.director.on(cc.Director.EVENT_AFTER_SCENE_LAUNCH, scene => {
      for (const node of scene.children) if (node.name !== 'mainGame') state.cleanUI(node);
    });
  };
})();
