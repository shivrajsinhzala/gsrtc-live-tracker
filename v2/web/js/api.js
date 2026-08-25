// Thin fetch wrapper. Every call returns null on failure instead of throwing — screens decide
// what "no data" looks like, so one bad connection doesn't crash a render mid-frame.
async function get(path) {
  try {
    const res = await fetch(path);
    if (!res.ok) return { ok: false, status: res.status, data: await res.json().catch(() => null) };
    return { ok: true, status: res.status, data: await res.json() };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}

export const api = {
  vehicle: (plate) => get(`/api/vehicle?plate=${encodeURIComponent(plate)}`),
  stations: (q) => get(`/api/stations?q=${encodeURIComponent(q)}`),
  nearby: (lat, lng) => get(`/api/nearby?lat=${lat}&lng=${lng}`),
  timetable: (from, to) => get(`/api/timetable?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
};
