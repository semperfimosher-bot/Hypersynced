import {
  getArtworkCacheResponse,
  putArtworkCacheResponse,
} from "./artworkCacheStorage.js";

const MAX_MEMORY_ENTRIES = 96;
const MAX_MEMORY_BYTES = 32 * 1024 * 1024;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const REVALIDATE_AFTER_MS = 12 * 60 * 60 * 1000;
const CACHE_KEY_ORIGIN = "https://artwork-cache.hypersynced.invalid/";
const memory = new Map();
const inflight = new Map();
// Keep artwork bursts below the API's deliberately small request/DB budget.
const MAX_CONCURRENT_ARTWORK_FETCHES = 2;
const MAX_TRANSIENT_FETCH_RETRIES = 2;
let activeArtworkFetches = 0;
const artworkFetchQueue = [];
let memoryBytes = 0;

async function withArtworkFetchSlot(operation) {
  if (activeArtworkFetches >= MAX_CONCURRENT_ARTWORK_FETCHES) {
    await new Promise((resolve) => artworkFetchQueue.push(resolve));
  }
  activeArtworkFetches += 1;
  try {
    return await operation();
  } finally {
    const next = artworkFetchQueue.shift();
    if (next) {
      // Hand the occupied slot directly to the next waiter; do not briefly
      // expose free capacity and allow a third request to race in.
      next();
    } else {
      activeArtworkFetches = Math.max(0, activeArtworkFetches - 1);
    }
  }
}

function retryDelay(response, attempt) {
  const retryAfter = Number(response?.headers?.get?.("Retry-After"));
  if (Number.isFinite(retryAfter) && retryAfter > 0) {
    return Math.min(2_000, Math.max(250, retryAfter * 1_000));
  }
  return 300 * (attempt + 1);
}

function normalizeArtworkUrl(source) {
  if (typeof source !== "string" || !source.trim()) return null;
  try {
    const url = new URL(source.trim(), globalThis.location?.href || "https://hypersynced.invalid/");
    for (const key of [...url.searchParams.keys()]) {
      if (/^(x-amz-|awsaccesskeyid$|signature$|expires$|policy$|key-pair-id$)/i.test(key)) {
        url.searchParams.delete(key);
      }
    }
    url.hash = "";
    return url.href;
  } catch {
    return source.trim();
  }
}

function cacheKey(source) {
  const normalized = normalizeArtworkUrl(source);
  return normalized ? CACHE_KEY_ORIGIN + encodeURIComponent(normalized) : null;
}

function bump(entry) {
  entry.lastUsed = Date.now();
  memory.delete(entry.key);
  memory.set(entry.key, entry);
}

function trimMemory() {
  while (memory.size > MAX_MEMORY_ENTRIES || memoryBytes > MAX_MEMORY_BYTES) {
    let candidate = null;
    for (const entry of memory.values()) {
      if (entry.refs === 0 && (!candidate || entry.lastUsed < candidate.lastUsed)) candidate = entry;
    }
    if (!candidate) break;
    memory.delete(candidate.key);
    memoryBytes = Math.max(0, memoryBytes - candidate.size);
    if (candidate.objectUrl && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(candidate.objectUrl);
    }
  }
}

function responseBlob(response) {
  if (!response || !response.ok) return Promise.resolve(null);
  const type = response.headers?.get?.("Content-Type") || "";
  if (type && !type.toLowerCase().startsWith("image/")) return Promise.resolve(null);
  return response.blob().then((blob) => (
    blob.size > 0 && blob.size <= MAX_IMAGE_BYTES ? blob : null
  )).catch(() => null);
}

async function fetchArtwork(source, key) {
  return withArtworkFetchSlot(async () => {
    try {
      const parsed = new URL(source, globalThis.location?.href || "https://hypersynced.invalid/");
      const isCatalogRoute = /\\/api\\/catalog\\/tracks\\/[^/]+\\/artwork$/.test(parsed.pathname);
      const sameOrigin = parsed.origin === globalThis.location?.origin;
      let response = null;
      for (let attempt = 0; attempt <= MAX_TRANSIENT_FETCH_RETRIES; attempt += 1) {
        response = await fetch(source, {
          cache: "default",
          credentials: isCatalogRoute ? "include" : sameOrigin ? "same-origin" : "omit",
        });
        if (response.ok) break;
        if (![429, 502, 503, 504].includes(response.status) || attempt === MAX_TRANSIENT_FETCH_RETRIES) {
          return null;
        }
        await new Promise((resolve) => setTimeout(resolve, retryDelay(response, attempt)));
      }
      const blob = await responseBlob(response);
      if (!blob) return null;
      const cachedResponse = new Response(blob, {
        headers: {
          "Content-Type": blob.type || response.headers.get("Content-Type") || "image/jpeg",
          "Content-Length": String(blob.size),
          ...(response.headers.get("ETag") ? { ETag: response.headers.get("ETag") } : {}),
          "X-Hypersynced-Cached-At": String(Date.now()),
        },
      });
      await putArtworkCacheResponse(key, cachedResponse, { maxBytes: MAX_IMAGE_BYTES });
      return blob;
    } catch {
      // Some signed object-storage hosts permit <img> but not CORS fetch.
      // The caller then falls back to the browser's native image loader.
      return null;
    }
  });
}

async function loadArtworkBlob(source, key) {
  try {
    const cached = await getArtworkCacheResponse(key);
    if (cached) {
      const blob = await responseBlob(cached);
      if (blob) {
        const savedAt = Number(cached.headers.get("X-Hypersynced-Cached-At")) || 0;
        if (!savedAt || Date.now() - savedAt > REVALIDATE_AFTER_MS) {
          void fetchArtwork(source, key);
        }
        return blob;
      }
    }
  } catch {
    // CacheStorage is an enhancement; native image loading remains available.
  }
  return fetchArtwork(source, key);
}

function createEntry(key, blob) {
  if (typeof URL.createObjectURL !== "function") return null;
  const objectUrl = URL.createObjectURL(blob);
  const entry = {
    key,
    blob,
    objectUrl,
    size: blob.size,
    refs: 0,
    lastUsed: Date.now(),
  };
  memory.set(key, entry);
  memoryBytes += entry.size;
  return entry;
}

export async function acquireArtworkImage(source) {
  if (typeof source !== "string" || !source.trim()) {
    return { url: "", direct: false, release() {} };
  }
  const key = cacheKey(source);
  if (!key) return { url: source, direct: true, release() {} };

  let entry = memory.get(key);
  if (!entry) {
    let pending = inflight.get(key);
    if (!pending) {
      pending = loadArtworkBlob(source, key).finally(() => inflight.delete(key));
      inflight.set(key, pending);
    }
    const blob = await pending;
    if (blob) entry = memory.get(key) || createEntry(key, blob);
  }

  if (!entry) return { url: source, direct: true, release() {} };
  entry.refs += 1;
  bump(entry);
  trimMemory();
  let released = false;
  return {
    url: entry.objectUrl,
    direct: false,
    release() {
      if (released) return;
      released = true;
      entry.refs = Math.max(0, entry.refs - 1);
      trimMemory();
    },
  };
}

export function getArtworkImageCacheStats() {
  return {
    entries: memory.size,
    bytes: memoryBytes,
    inflight: inflight.size,
  };
}

export function clearArtworkImageMemory() {
  for (const entry of memory.values()) {
    if (entry.objectUrl && typeof URL.revokeObjectURL === "function") URL.revokeObjectURL(entry.objectUrl);
  }
  memory.clear();
  memoryBytes = 0;
}
