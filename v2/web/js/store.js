// localStorage only — nothing leaves the device, same rule as v1.
const KEY = 'st2:';

export const store = {
  get(name, fallback = null) {
    try {
      const raw = localStorage.getItem(KEY + name);
      return raw === null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  },
  set(name, value) {
    try { localStorage.setItem(KEY + name, JSON.stringify(value)); } catch { /* storage full/blocked */ }
  },
  remove(name) {
    try { localStorage.removeItem(KEY + name); } catch { /* ignore */ }
  },
};
