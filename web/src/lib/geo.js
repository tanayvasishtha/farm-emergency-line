// Location and the nearest hospital that can treat this emergency.
// Works offline: GPS plus the bundled hospital CSV. A place name from
// OpenStreetMap is added only when the network answers within 3 seconds.

export function parseCsv(text) {
  const [head, ...rows] = text.trim().split(/\r?\n/);
  const keys = head.split(",");
  return rows.map((row) => {
    const cells = row.split(",");
    const rec = Object.fromEntries(keys.map((k, i) => [k, (cells[i] ?? "").trim()]));
    rec.lat = Number(rec.lat);
    rec.lon = Number(rec.lon);
    return rec;
  });
}

export function distanceKm(a, b) {
  const R = 6371;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Nearest hospital whose `need` column is "yes". Falls back to the nearest of
// any kind when none that qualifies is within `maxKm`.
export function nearestHospital(hospitals, need, here, maxKm = 80) {
  const withDist = hospitals
    .map((h) => ({ ...h, km: distanceKm(here, h) }))
    .sort((a, b) => a.km - b.km);
  const qualifies = (h) => need === "any" || h[need] === "yes";
  const best = withDist.find(qualifies);
  if (best && best.km <= maxKm) return { hospital: best, matchedNeed: true };
  return { hospital: withDist[0], matchedNeed: need === "any" };
}

// The browser's own timeout only starts after the permission prompt is
// answered, so an ignored prompt would wait forever. Race our own timer.
export function getPosition(timeoutMs = 6000) {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    setTimeout(() => resolve(null), timeoutMs + 500);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 60000 }
    );
  });
}

export async function placeName(here, lang) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3000);
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=14&lat=${here.lat}&lon=${here.lon}&accept-language=${lang},en`;
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) return null;
    const data = await res.json();
    const a = data.address || {};
    return [a.village || a.hamlet || a.suburb || a.town || a.city, a.county || a.state_district].filter(Boolean).join(", ") || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Ambulance number for where the phone is. 108 in most states; Delhi uses 102.
// Works offline (a box around Delhi NCT). 112 works everywhere as a backup.
export function ambulanceNumber(here) {
  if (here && here.lat > 28.4 && here.lat < 28.89 && here.lon > 76.83 && here.lon < 77.35) return "102";
  return "108";
}

// When there is no GPS: match a spoken town or village name against the list.
export function townFromSpeech(text, hospitals) {
  const t = String(text || "").toLowerCase();
  return hospitals.find((h) => t.includes(h.town.toLowerCase()) || (h.town_local && t.includes(h.town_local))) || null;
}

export function formatCoords(here) {
  return `${here.lat.toFixed(5)}, ${here.lon.toFixed(5)}`;
}
