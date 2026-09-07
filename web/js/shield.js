/**
 * Anti-tamper & inspection deterrent shield.
 *
 * Commuters rely on fast, distraction-free bus tracking. Casual inspection and unauthorized
 * reverse-engineering of live client routes and upstream interfaces are actively deterred.
 */

(function initShield() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  // 1. Prevent context menu inspection (Right Click -> Inspect)
  document.addEventListener('contextmenu', (e) => {
    const target = e.target;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
      return;
    }
    e.preventDefault();
  }, { capture: true });

  // 2. Prevent DevTools, inspect, and source view keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    const key = e.key ? e.key.toLowerCase() : '';
    const code = e.keyCode || 0;

    // NEVER block reload / hard reload: Ctrl+R, Ctrl+Shift+R, Cmd+R, Cmd+Shift+R, F5
    if (key === 'r' || code === 82 || key === 'f5' || code === 116) {
      return;
    }

    // F12
    if (key === 'f12' || code === 123) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }

    // Ctrl+Shift+I / J / C or Cmd+Opt+I / J / C (DevTools & Element Inspector)
    if ((e.ctrlKey || e.metaKey) && (e.shiftKey || e.altKey)) {
      if (key === 'i' || key === 'j' || key === 'c' || code === 73 || code === 74 || code === 67) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
    }

    // Ctrl+U / Cmd+Opt+U (View Page Source)
    if ((e.ctrlKey && key === 'u') || (e.metaKey && e.altKey && key === 'u') || ((e.ctrlKey || e.metaKey) && code === 85)) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }

    // Ctrl+S / Cmd+S (Save Page)
    if ((e.ctrlKey || e.metaKey) && (key === 's' || code === 83)) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, { capture: true });

  // 3. Prevent dragging of UI elements
  document.addEventListener('dragstart', (e) => {
    const target = e.target;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
    e.preventDefault();
  }, { capture: true });

  // 4. Strict text selection boundary — only plates, PNRs, and inputs are selectable
  document.addEventListener('selectstart', (e) => {
    const target = e.target;
    if (!target) return;
    const allowed = target.closest && target.closest(
      'input, textarea, [contenteditable="true"], .plate, .plate-group, .plate-sm, .plate-val, .bus-plate, .tile-plate, .pnr-val, .pnr-number, .selectable, [data-selectable], .copyable, .user-select-text'
    );
    if (!allowed) {
      e.preventDefault();
    }
  }, { capture: true });

  // 5. Console suppression and warning banner
  try {
    const noop = () => {};
    const methods = ['log', 'debug', 'info', 'dir', 'table', 'trace'];
    for (let i = 0; i < methods.length; i++) {
      const m = methods[i];
      if (console && console[m]) {
        console[m] = noop;
      }
    }
    console.warn = noop;
  } catch (e) {}

  // 6. Dynamic anti-debugger trap & devtools detection
  // In normal commuter browsing this executes in microseconds without pause.
  // When DevTools is opened, the runtime halts on the dynamic constructor breakpoint.
  function launchTrap() {
    try {
      const dbg = (() => {}).constructor('debugger');
      dbg();
    } catch (e) {}

    // Check if devtools panel is docked and open
    const widthDiff = window.outerWidth - window.innerWidth;
    const heightDiff = window.outerHeight - window.innerHeight;
    if (widthDiff > 160 || heightDiff > 160) {
      try {
        console.clear();
      } catch (e) {}
    }
  }

  // Periodic protection cycle
  setInterval(launchTrap, 800);
})();

export const shieldActive = true;
