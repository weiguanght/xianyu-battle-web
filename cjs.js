/* Small CommonJS bridge for the helpers in the original build. No network require. */
(() => {
  const factories = new Map(), cache = new Map();
  function resolve(name, from = "") {
    let path = name.startsWith(".") ? from.slice(0, from.lastIndexOf("/") + 1) + name : name;
    const parts = [];
    for (const part of path.split("/")) {
      if (part === "..") parts.pop();
      else if (part && part !== ".") parts.push(part);
    }
    path = parts.join("/");
    return path.endsWith(".js") ? path : path + ".js";
  }
  function require(name, from) {
    const key = resolve(name, from);
    if (cache.has(key)) return cache.get(key).exports;
    const factory = factories.get(key);
    if (!factory) throw new Error("Missing local CommonJS module: " + key);
    const module = {exports: {}};
    cache.set(key, module);
    factory(module.exports, dep => require(dep, key), module);
    return module.exports;
  }
  window.__cjs = {
    define(key, factory) { factories.set(key, factory); },
    run(key, factory) { factories.set(key, factory); return require(key); },
    require
  };
  window.global = window;
})();
