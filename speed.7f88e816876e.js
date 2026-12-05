/* Use the game's ORIGINAL shared speed API for main battles and city defense.
 * No extra dt multiplier, frame-rate change, scene polling or save rewriting. */
(() => {
  const state = window.__offline;
  const button = document.getElementById('speed-toggle');
  const choices = [1, 2, 3], storageKey = 'offline:playSpeed';
  let manager, selected = 1;
  try {
    const saved = Number(localStorage.getItem(storageKey));
    if (choices.includes(saved)) selected = saved;
  } catch {} // Storage restrictions must not block speed changes or gameplay.
  const speed = state.playSpeed = {value:selected, ready:false};
  function render() {
    if (!button) return;
    const next = choices[(choices.indexOf(speed.value) + 1) % choices.length];
    button.textContent = speed.value + '×';
    button.disabled = !speed.ready;
    button.setAttribute('aria-label', `游戏速度 ${speed.value} 倍，点击切换到 ${next} 倍`);
  }
  speed.set = value => {
    if (!choices.includes(value)) return;
    speed.value = value;
    try {localStorage.setItem(storageKey, String(value));} catch {}
    // Selecting a speed while a native pause panel is open must NOT resume it.
    // Its normal resume/reset call will pick up the newly selected speed.
    if (manager && manager.gameTimeScale > 0 && !manager.isStopGame) {
      manager.changeGameTimeScale(value);
    }
    render();
  };
  speed.cycle = () => speed.set(choices[(choices.indexOf(speed.value) + 1) % choices.length]);
  speed.patchExport = (module, value, key) => {
    if (!module.endsWith('/GameMgr.ts') || key !== 'default'
      || !value || typeof value.changeGameTimeScale !== 'function' || manager === value) return;
    const change = value.changeGameTimeScale;
    manager = value;
    manager.changeGameTimeScale = function(value) {
      // Keep native zero-speed pauses. All positive speed requests use this
      // selector, so entering/retrying a scene cannot silently reset 2×/3×,
      // and the original built-in acceleration cannot multiply it again.
      return change.call(this, value > 0 ? speed.value : value);
    };
    if (manager.gameTimeScale > 0 && !manager.isStopGame) manager.changeGameTimeScale(speed.value);
    speed.ready = true;
    render();
  };
  if (button) button.onclick = speed.cycle;
  render();
})();
