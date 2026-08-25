// Small shared helpers. Escaping is not optional: every string in these responses came from
// the upstream operator, unescaped, and some of it is genuinely someone else's user input
// (route names, station names) — same rule v1 lives by.
export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

// The upstream sends the literal string "N/A" for "no value" almost as often as it sends
// nothing at all — normalise both to null so callers only ever check one thing.
export function clean(s) {
  const v = String(s ?? '').trim();
  return (!v || v.toUpperCase() === 'N/A') ? null : v;
}

export function debounce(fn, ms) {
  let t = null;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

/**
 * Wires a text input to a station-search dropdown. `search(q)` resolves to a list of
 * `{ id, name, nameGu, city }`; `onPick(station)` fires when one is chosen. Returns a
 * `setValue(name)` function so callers can preset the field (e.g. from a saved commute).
 */
export function attachAutocomplete(input, listEl, search, onPick) {
  let items = [];
  let active = false;

  const close = () => { listEl.hidden = true; active = false; };
  const open = () => { listEl.hidden = false; active = true; };

  const run = debounce(async () => {
    const q = input.value.trim();
    if (q.length < 2) return close();
    items = await search(q);
    if (!items.length) return close();
    listEl.innerHTML = items.map((s, i) => `
      <button type="button" class="suggest-item" data-i="${i}">
        ${esc(s.name)}
        <span class="suggest-sub">${esc(s.city || s.nameGu || '')}</span>
      </button>`).join('');
    open();
  }, 250);

  input.addEventListener('input', run);
  input.addEventListener('focus', () => { if (items.length) open(); });
  document.addEventListener('click', (e) => {
    if (e.target !== input && !listEl.contains(e.target)) close();
  });
  listEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.suggest-item');
    if (!btn) return;
    const s = items[Number(btn.dataset.i)];
    if (!s) return;
    input.value = s.name;
    input.dataset.stationId = s.id;
    close();
    onPick(s);
  });

  return {
    setValue(name, id) {
      input.value = name || '';
      if (id) input.dataset.stationId = id;
    },
  };
}
