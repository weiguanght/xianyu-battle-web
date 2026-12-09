/* Browser entry for the original game; no WeChat adapters or remote SDKs. */
(async () => {
  const status = document.getElementById("boot-status");
  const scriptLoads = new Map();
  function loadScript(path) {
    path = path.replace(/^\/+/, "");
    if (scriptLoads.has(path)) return scriptLoads.get(path);
    const promise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      const fail = error => {
        clearTimeout(timer);
        script.onload = script.onerror = null;
        scriptLoads.delete(path);
        script.remove();
        reject(error);
      };
      const timer = setTimeout(() => fail(new Error('本地脚本加载超时：' + path)), 15000);
      script.src = path;
      script.onload = () => {clearTimeout(timer); resolve();};
      script.onerror = () => fail(new Error("本地脚本加载失败：" + path));
      document.head.appendChild(script);
    });
    scriptLoads.set(path, promise);
    return promise;
  }
  try {
    if (location.protocol === 'file:') throw new Error('请通过静态服务器打开：在项目目录运行 python3 tools/serve_web.py，然后访问 http://localhost:8765/');
    window.__wxRequire = loadScript;
    window.__offline.loadScript = loadScript;
    const root = new URL('./', location.href);
    window.__assetKey = url => {
      const path = new URL(url, root);
      return path.origin === root.origin && path.pathname.startsWith(root.pathname)
        ? decodeURI(path.pathname.slice(root.pathname.length)) : '';
    };
    System.warmup({
      importMap: {imports: {cc: "./../cocos-js/cc.js", "plugin:cocos/": "./../cocos-js/"}},
      importMapUrl: "src/import-map.js",
      defaultHandler: loadScript,
      handlers: {"project:": loadScript, "plugin:cocos/": path => loadScript("cocos-js/" + path)}
    });
    // This minigame SystemJS warmup replaces named-register instantiation and
    // reverse-maps cc to its alias. Check canonical names before its handler.
    const instantiate = System.instantiate;
    System.instantiate = function(url, parent) {
      const registered = this.registerRegistry[url];
      if (registered) {this.registerRegistry[url] = null; return registered;}
      return instantiate.call(this, url, parent);
    };
    await Promise.all([loadScript('asset-pack.js'), loadScript('engine-pack.js')]);
    const cc = await System.import("cc");
    window.__offline.cc = cc;
    window.__offline.installUI(cc);
    status.textContent = "正在加载原游戏资源…";
    await cc.game.init({
      debugMode: cc.DebugMode.WARN,
      settingsPath: new URL("src/settings.4a519.json", location.href).href,
      overrideSettings: {profiling: {showFPS: false}},
      canvas: document.getElementById("GameCanvas")
    });
    // Original downloader registers bundle scripts as System modules.
    cc.assetManager.downloader.register(".js", (url, options, callback) => {
      loadScript(url).then(() => callback(null), callback);
    });
    await cc.game.run();
    document.getElementById("boot").hidden = true;
    document.getElementById("boot").style.display = "none";
    window.__offline.started = true;
    window.__offline.portrait?.attach(cc);
  } catch (error) {
    console.error("[offline boot]", error);
    status.textContent = "启动失败：" + (error.stack || error.message || error);
    document.getElementById("retry").hidden = false;
  }
  document.getElementById("retry").onclick = () => location.reload();
})();
