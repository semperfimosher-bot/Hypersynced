const PREFIX = "hypersynced:library-artist-artwork:v1:";
const MAX_ITEMS = 500;
const TTL_MS = 30 * 24 * 60 * 60 * 1000;

function keyFor(owner) {
  const value = String(owner ?? "").trim().toLowerCase();
  return value ? PREFIX + encodeURIComponent(value) : null;
}

function normalizeName(value) {
  return String(value ?? "").normalize("NFKC").toLocaleLowerCase().trim();
}

export function readArtistArtworkCache(owner, now = Date.now()) {
  const key = keyFor(owner);
  if (!key) return {};
  try {
    const raw = globalThis.localStorage?.getItem(key);
    if (!raw) return {};
    const snapshot = JSON.parse(raw);
    if (!Number.isFinite(snapshot?.savedAt) || now - snapshot.savedAt > TTL_MS || snapshot.savedAt > now + 60_000) {
      globalThis.localStorage?.removeItem(key);
      return {};
    }
    return Object.fromEntries(Object.entries(snapshot.items ?? {}).filter(([, url]) => typeof url === "string" && url.trim()).slice(0, MAX_ITEMS));
  } catch {
    return {};
  }
}

export function writeArtistArtworkCache(owner, items, now = Date.now()) {
  const key = keyFor(owner);
  if (!key || !items || typeof items !== "object") return false;
  try {
    const entries = Object.entries(items).filter(([name, url]) => normalizeName(name) && typeof url === "string" && url.trim()).slice(-MAX_ITEMS);
    globalThis.localStorage?.setItem(key, JSON.stringify({ savedAt: now, items: Object.fromEntries(entries) }));
    return true;
  } catch {
    return false;
  }
}

export function artistArtworkCacheKey(name) {
  return normalizeName(name);
}
