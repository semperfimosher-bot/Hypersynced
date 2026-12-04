import { resolveArtworkUrl } from "./artworkUrl.js";
import { refreshSearchArtwork } from "./searchArtworkCache.js";
const MAX_WARMED_ARTWORK_URLS = 600;
const PERSISTED_ARTWORK_URLS_KEY = "hypersynced:warmed-artwork-urls:v1";
const PERSISTED_ARTWORK_URL_LIMIT = 600;
const MAX_PRECONNECTED_ORIGINS = 4;
const MAX_PREFETCH_CONCURRENCY = 3;
const MAX_PREFETCH_PER_BATCH = 8;
const warmedArtworkUrls = new Set();
const warmedArtworkOrigins = new Set();
const pendingArtworkFetches = new Set();
const artworkFetchQueue = [];

function readPersistedArtworkUrls() {
  try {
    const raw = globalThis.localStorage?.getItem(PERSISTED_ARTWORK_URLS_KEY);
    const urls = raw ? JSON.parse(raw) : [];
    return Array.isArray(urls) ? urls.filter((url) => typeof url === "string").slice(-PERSISTED_ARTWORK_URL_LIMIT) : [];
  } catch { return []; }
}
function persistWarmedArtworkUrls() {
  try { globalThis.localStorage?.setItem(PERSISTED_ARTWORK_URLS_KEY, JSON.stringify([...warmedArtworkUrls].slice(-PERSISTED_ARTWORK_URL_LIMIT))); } catch {}
}
function rawArtwork(track) {
  return track?.artwork_url ?? track?.artworkUrl ?? track?.cover_url ?? track?.image_url ?? null;
}
function primeArtworkOrigin(rawUrl) {
  const document = globalThis.document;
  if (!document?.head || typeof document.createElement !== "function") return false;
  let url;
  try { url = new URL(resolveArtworkUrl(rawUrl), document.baseURI || globalThis.location?.href); } catch { return false; }
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  const baseOrigin = (() => { try { return new URL(document.baseURI || globalThis.location?.href).origin; } catch { return ""; } })();
  if (!url.origin || url.origin === baseOrigin || warmedArtworkOrigins.has(url.origin) || warmedArtworkOrigins.size >= MAX_PRECONNECTED_ORIGINS) return false;
  const dns = document.createElement("link"); dns.rel = "dns-prefetch"; dns.href = url.origin; document.head.appendChild(dns);
  const connection = document.createElement("link"); connection.rel = "preconnect"; connection.href = url.origin; connection.crossOrigin = "anonymous"; document.head.appendChild(connection);
  warmedArtworkOrigins.add(url.origin);
  return true;
}
function drainArtworkFetchQueue() {
  while (pendingArtworkFetches.size < MAX_PREFETCH_CONCURRENCY && artworkFetchQueue.length) {
    const url = artworkFetchQueue.shift();
    if (!url || pendingArtworkFetches.has(url)) continue;
    pendingArtworkFetches.add(url);
    void refreshSearchArtwork(url).then((blob) => {
      if (!blob) {
        warmedArtworkUrls.delete(url);
        persistWarmedArtworkUrls();
      }
    }).finally(() => {
      pendingArtworkFetches.delete(url);
      drainArtworkFetchQueue();
    });
  }
}
export function warmArtworkUrls(rawUrls, limit = 8, _priority = false) {
  if (!Array.isArray(rawUrls) || !globalThis.document?.head) return 0;
  const batchLimit = Math.min(MAX_PREFETCH_PER_BATCH, Math.max(0, Number(limit) || 0));
  let prepared = 0;
  for (const raw of rawUrls) {
    if (prepared >= batchLimit) break;
    const url = resolveArtworkUrl(raw);
    if (!url || warmedArtworkUrls.has(url)) continue;
    warmedArtworkUrls.add(url); primeArtworkOrigin(url); artworkFetchQueue.push(url);
    while (warmedArtworkUrls.size > MAX_WARMED_ARTWORK_URLS) warmedArtworkUrls.delete(warmedArtworkUrls.values().next().value);
    prepared += 1;
  }
  if (prepared) { persistWarmedArtworkUrls(); drainArtworkFetchQueue(); }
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
    if (tracks.length) urls.push(...tracks.slice(0, 4).map(rawArtwork));
    else if (Array.isArray(playlist?.artwork_urls) && playlist.artwork_urls.length) urls.push(...playlist.artwork_urls.slice(0, 4));
    else if (playlist?.artwork_url || playlist?.artworkUrl) urls.push(playlist.artwork_url ?? playlist.artworkUrl);
  }
  return warmArtworkUrls(urls, limit, true);
}
if (globalThis.document?.head) warmArtworkUrls(readPersistedArtworkUrls(), 4, true);
