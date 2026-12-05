/* Text-only installation entry. No game, media, storage deletion or backend. */
(() => {
  const build = document.querySelector('meta[name="game-build"]').content;
  const standalone = navigator.standalone === true
    || window.matchMedia('(display-mode: standalone)').matches
    || window.matchMedia('(display-mode: fullscreen)').matches;
  document.getElementById('install-diagnostics').textContent = [
    '安装页版本：' + build,
    '主屏幕信号：' + String(navigator.standalone),
    '独立显示模式：' + standalone,
    '浏览器：' + navigator.userAgent
  ].join('\n');
  // Legacy iOS may save this document instead of the manifest start_url.
  // This is an in-scope navigation, preserving the installed app window.
  if (standalone) {
    document.getElementById('install-status').textContent = '已在主屏幕模式，正在进入游戏…';
    location.replace(new URL('./index.html', location.href).href);
    return;
  }
  if (!('serviceWorker' in navigator) || !isSecureContext) return;
  navigator.serviceWorker.register('./sw.js', {updateViaCache:'none'})
    .then(registration => registration.update())
    .then(() => {
      document.getElementById('install-status').textContent = '已请求检查游戏更新。请在本安装页通过分享菜单添加到主屏幕，不要先返回旧游戏入口。';
    })
    .catch(() => {
      document.getElementById('install-status').textContent = '游戏缓存更新暂未成功，但本安装页已带主屏幕配置，仍可通过分享菜单添加。首次游玩请保持联网。';
    });
})();
