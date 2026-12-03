import { resolveArtworkUrl } from "./artworkUrl.js";

const MAX_WARMED_ARTWORK_URLS = 600;
const PERSISTED_ARTWORK_URLS_KEY = "hypersynced:warmed-artwork-urls:v1";
const PERSISTED_ARTWORK_URL_LIMIT = 600;
const MAX_PRECONNECTED_ORIGINS = 4;

const warmedArtworkUrls = new Set();
const warmedArtworkOrigins = new Set();

function readPersistedArtworkUrls() {
  try {
    const raw = globalThis.localStorage?.getItem(PERSISTED_ARTWORK_URLS_KEY);
    const urls = raw ? JSON.parse(raw) : [];
    return Array.isArray(urls)
      ? urls.filter((url) => typeof url === "string").slice(-PERSISTED_ARTWORK_URL_LIMIT)
      : [];
  } catch {
    return [];
  }
}

function persistWarmedArtworkUrls() {
  try {
    const urls = [...warmedArtworkUrls].slice(-PERSISTED_ARTWORK_URL_LIMIT);
    globalThis.localStorage?.setItem(PERSISTED_ARTWORK_URLS_KEY, JSON.stringify(urls));
  } catch {}
}

function rawArtwork(track) {
  return track?.artwork_url ?? track?.artworkUrl ?? null;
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

  const baseOrigin = (() => {
    try {
      return new URL(document.baseURI || globalThis.location?.href).origin;
    } catch {
      return "";
    }
  })();
  if (!url.origin || url.origin === baseOrigin || warmedArtworkOrigins.has(url.origin)) return false;
  if (warmedArtworkOrigins.size >= MAX_PRECONNECTED_ORIGINS) return false;

  // These hints establish DNS/TLS ahead of an image request without fetching
  // artwork, calling the API, or touching the database.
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

// Prepare a small number of likely artwork origins. This intentionally does
// not create Image objects or download image bytes: visible img elements make
// the actual request, and the browser's HTTP cache reuses the response later.
export function warmArtworkUrls(rawUrls, limit = 8, _priority = false) {
  if (!Array.isArray(rawUrls) || !globalThis.document?.head) return 0;
  const batchLimit = Math.min(32, Math.max(0, Number(limit) || 0));
  let prepared = 0;

  for (const raw of rawUrls) {
    if (prepared >= batchLimit) break;
    const url = resolveArtworkUrl(raw);
    if (!url || warmedArtworkUrls.has(url)) continue;

    warmedArtworkUrls.add(url);
    primeArtworkOrigin(url);
    while (warmedArtworkUrls.size > MAX_WARMED_ARTWORK_URLS) {
      warmedArtworkUrls.delete(warmedArtworkUrls.values().next().value);
    }
    prepared += 1;
  }

  if (prepared > 0) persistWarmedArtworkUrls();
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
    if (Array.isArray(playlist?.tracks) && playlist.tracks.length) {
      urls.push(...playlist.tracks.slice(0, 4).map(rawArtwork));
    } else if (Array.isArray(playlist?.artwork_urls) && playlist.artwork_urls.length) {
      urls.push(...playlist.artwork_urls.slice(0, 4));
    } else if (playlist?.artwork_url || playlist?.artworkUrl) {
      urls.push(playlist.artwork_url ?? playlist.artworkUrl);
    }
  }
  return warmArtworkUrls(urls, limit, true);
}

// Reuse only the previous session's origins; this creates connection hints,
// not image requests. Actual artwork remains lazy until a visible row needs it.
if (globalThis.document?.head) {
  warmArtworkUrls(readPersistedArtworkUrls(), 8, true);
}
