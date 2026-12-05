/* Browser entry for the original game; no WeChat adapters or remote SDKs. */
(async () => {
  const status = document.getElementById("boot-status");
  const scriptLoads = new Map();
  function loadScript(path) {
    path = path.replace(/^\/+/, "");
    if (scriptLoads.has(path)) return scriptLoads.get(path);
    const promise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = path;
      script.onload = resolve;
      script.onerror = () => reject(new Error("本地脚本加载失败：" + path));
      document.head.appendChild(script);
    });
    scriptLoads.set(path, promise);
    return promise;
  }
  try {
    if (location.protocol === 'file:') throw new Error('请通过静态服务器打开：在项目目录运行 python3 tools/serve_web.py，然后访问 http://localhost:8765/');
    window.__wxRequire = loadScript;
    System.warmup({
      importMap: {imports: {cc: "./../cocos-js/cc.js", "plugin:cocos/": "./../cocos-js/"}},
      importMapUrl: "src/import-map.js",
      defaultHandler: loadScript,
      handlers: {"project:": loadScript, "plugin:cocos/": path => loadScript("cocos-js/" + path)}
    });
    const cc = await System.import("cc");
    window.__offline.cc = cc;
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
  } catch (error) {
    console.error("[offline boot]", error);
    status.textContent = "启动失败：" + (error.stack || error.message || error);
    document.getElementById("retry").hidden = false;
  }
  document.getElementById("retry").onclick = () => location.reload();
})();
