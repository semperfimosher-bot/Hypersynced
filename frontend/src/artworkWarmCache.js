import { resolveArtworkUrl } from "./artworkUrl.js";
import { refreshSearchArtwork } from "./searchArtworkCache.js";
import { enqueueResourceWarmTask } from "./resourceWarmScheduler.js";

const MAX_WARMED_ARTWORK_URLS = 600;
const PERSISTED_ARTWORK_URLS_KEY = "hypersynced:warmed-artwork-urls:v1";
const PERSISTED_ARTWORK_URL_LIMIT = 600;
const ARTWORK_REWARM_AFTER_MS = 12 * 60 * 60 * 1000;
const MAX_PRECONNECTED_ORIGINS = 4;
const MAX_PREFETCH_PER_BATCH = 24;
const warmedArtworkUrls = new Map();
const warmedArtworkOrigins = new Set();
const pendingArtworkUrls = new Set();

function readPersistedArtworkUrls() {
  try {
    const raw = globalThis.localStorage?.getItem(PERSISTED_ARTWORK_URLS_KEY);
    const saved = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(saved)) return [];
    const now = Date.now();
    return saved
      .filter((entry) =>
        entry &&
        typeof entry.url === "string" &&
        Number.isFinite(Number(entry.warmedAt)) &&
        now - Number(entry.warmedAt) < ARTWORK_REWARM_AFTER_MS
      )
      .slice(-PERSISTED_ARTWORK_URL_LIMIT);
  } catch {
    return [];
  }
}

function persistWarmedArtworkUrls() {
  try {
    const saved = [...warmedArtworkUrls.entries()]
      .slice(-PERSISTED_ARTWORK_URL_LIMIT)
      .map(([url, warmedAt]) => ({ url, warmedAt }));
    globalThis.localStorage?.setItem(PERSISTED_ARTWORK_URLS_KEY, JSON.stringify(saved));
  } catch {
    // Persistence is an optimization; in-memory warming must remain available.
  }
}

function rawArtwork(track) {
  return track && typeof track === "object" ? resolveArtworkUrl(track) : null;
}

function primeArtworkOrigin(rawUrl) {
  const document = globalThis.document;
  if (!document?.head || typeof document.createElement !== "function") return false;

  let url;
  try {
    url = new URL(resolveArtworkUrl(rawUrl), document.baseURI || globalThis.location?.href);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;

  let baseOrigin = "";
  try {
    baseOrigin = new URL(document.baseURI || globalThis.location?.href).origin;
  } catch {
    // Let the browser apply its default connection policy.
  }
  if (
    !url.origin ||
    url.origin === baseOrigin ||
    warmedArtworkOrigins.has(url.origin) ||
    warmedArtworkOrigins.size >= MAX_PRECONNECTED_ORIGINS
  ) {
    return false;
  }

  const dns = document.createElement("link");
  dns.rel = "dns-prefetch";
  dns.href = url.origin;
  document.head.appendChild(dns);

  const connection = document.createElement("link");
  connection.rel = "preconnect";
  connection.href = url.origin;
  connection.crossOrigin = "anonymous";
  document.head.appendChild(connection);

  warmedArtworkOrigins.add(url.origin);
  return true;
}

function scheduleArtworkFetch(url, priority) {
  const task = enqueueResourceWarmTask(`artwork:${url}`, {
    owner: "artwork",
    priority: priority ? 80 : 20,
    run: async () => {
      try {
        const blob = await refreshSearchArtwork(url);
        if (!blob) {
          warmedArtworkUrls.delete(url);
          persistWarmedArtworkUrls();
        }
        return blob;
      } finally {
        pendingArtworkUrls.delete(url);
      }
    },
  });

  if (!task.accepted) {
    warmedArtworkUrls.delete(url);
    persistWarmedArtworkUrls();
    return false;
  }
  pendingArtworkUrls.add(url);
  const clearFailedWarm = () => {
    warmedArtworkUrls.delete(url);
    pendingArtworkUrls.delete(url);
    persistWarmedArtworkUrls();
  };
  void task.promise.then((result) => {
    if (result?.skipped) clearFailedWarm();
  }).catch(clearFailedWarm);
  return true;
}

export function warmArtworkUrls(rawUrls, limit = 8, priority = false) {
  if (!Array.isArray(rawUrls) || !globalThis.document?.head) return 0;
  const batchLimit = Math.min(MAX_PREFETCH_PER_BATCH, Math.max(0, Number(limit) || 0));
  let prepared = 0;

  for (const raw of rawUrls) {
    if (prepared >= batchLimit) break;
    const url = resolveArtworkUrl(raw);
    if (!url) continue;

    if (warmedArtworkUrls.has(url)) {
      if (priority && pendingArtworkUrls.has(url)) scheduleArtworkFetch(url, true);
      continue;
    }

    warmedArtworkUrls.set(url, Date.now());
    primeArtworkOrigin(url);
    if (scheduleArtworkFetch(url, priority)) {
      while (warmedArtworkUrls.size > MAX_WARMED_ARTWORK_URLS) {
        warmedArtworkUrls.delete(warmedArtworkUrls.keys().next().value);
      }
      prepared += 1;
    }
  }

  if (prepared) persistWarmedArtworkUrls();
  return prepared;
}

export function warmTrackArtwork(tracks, limit = 8, priority = false) {
  if (!Array.isArray(tracks)) return 0;
  return warmArtworkUrls(tracks.map(rawArtwork), limit, priority);
}

export function warmPlaylistArtwork(playlists, limit = 8) {
  if (!Array.isArray(playlists)) return 0;
  const urls = [];
  for (const playlist of playlists) {
    const tracks = Array.isArray(playlist?.tracks) ? playlist.tracks : [];
    if (tracks.length) {
      urls.push(...tracks.slice(0, 4).map(rawArtwork));
    } else if (Array.isArray(playlist?.artwork_urls) && playlist.artwork_urls.length) {
      urls.push(...playlist.artwork_urls.slice(0, 4));
    } else if (playlist?.artwork_url || playlist?.artworkUrl) {
      urls.push(playlist.artwork_url ?? playlist.artworkUrl);
    }
  }
  return warmArtworkUrls(urls, limit, true);
}

if (globalThis.document?.head) {
  for (const entry of readPersistedArtworkUrls()) {
    warmedArtworkUrls.set(entry.url, Number(entry.warmedAt));
  }
}
