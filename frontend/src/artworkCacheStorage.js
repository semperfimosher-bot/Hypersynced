import { readBoundedResponse } from "./boundedResponse.js";

export const ARTWORK_CACHE_NAME = "hypersynced-http-artwork-v1";

const MAX_ARTWORK_CACHE_ENTRIES = 320;
const MAX_ARTWORK_CACHE_BYTES = 64 * 1024 * 1024;
const DEFAULT_ARTWORK_CACHE_BYTES = 32 * 1024 * 1024;
const MAX_ARTWORK_ENTRY_BYTES = 12 * 1024 * 1024;
const LAST_USED_HEADER = "X-Hypersynced-Last-Used";
const CACHED_AT_HEADER = "X-Hypersynced-Cached-At";
const CACHED_SIZE_HEADER = "X-Hypersynced-Size";

function getCacheStorage() {
  return globalThis.caches && typeof globalThis.caches.open === "function"
    ? globalThis.caches
    : null;
}

async function getArtworkBudgetBytes() {
  try {
    const estimate = await globalThis.navigator?.storage?.estimate?.();
    const quota = Number(estimate?.quota);
    const usage = Number(estimate?.usage);
    if (!Number.isFinite(quota) || quota <= 0) return DEFAULT_ARTWORK_CACHE_BYTES;

    let budget = Math.min(MAX_ARTWORK_CACHE_BYTES, Math.max(8 * 1024 * 1024, quota * 0.08));
    if (Number.isFinite(usage) && usage / quota >= 0.9) {
      budget = Math.min(budget, Math.max(4 * 1024 * 1024, quota * 0.03));
    }
    return budget;
  } catch {
    return DEFAULT_ARTWORK_CACHE_BYTES;
  }
}

async function readResponseSize(response) {
  const storedSize = response.headers.get(CACHED_SIZE_HEADER);
  const knownSize = storedSize == null ? NaN : Number(storedSize);
  if (Number.isSafeInteger(knownSize) && knownSize >= 0) return knownSize;
  try {
    return (await readBoundedResponse(response.clone(), MAX_ARTWORK_ENTRY_BYTES)).byteLength;
  } catch {
    return MAX_ARTWORK_ENTRY_BYTES + 1;
  }
}

async function trimArtworkCache(cache, budgetBytes, keepUrl = null) {
  const requests = await cache.keys();
  const entries = [];
  let totalBytes = 0;

  for (const request of requests) {
    const response = await cache.match(request);
    if (!response) continue;
    const bytes = await readResponseSize(response);
    if (bytes > MAX_ARTWORK_ENTRY_BYTES) {
      await cache.delete(request);
      continue;
    }
    const lastUsed = Number(response.headers.get(LAST_USED_HEADER))
      || Number(response.headers.get(CACHED_AT_HEADER))
      || 0;
    entries.push({ request, bytes, lastUsed });
    totalBytes += bytes;
  }

  entries.sort((left, right) => left.lastUsed - right.lastUsed);
  let count = entries.length;
  for (const entry of entries) {
    if (count <= MAX_ARTWORK_CACHE_ENTRIES && totalBytes <= budgetBytes) break;
    if (entry.request.url === keepUrl && count <= MAX_ARTWORK_CACHE_ENTRIES) continue;
    await cache.delete(entry.request);
    count -= 1;
    totalBytes -= entry.bytes;
  }
}

export async function getArtworkCacheResponse(requestOrUrl) {
  const storage = getCacheStorage();
  if (!storage) return null;
  try {
    const cache = await storage.open(ARTWORK_CACHE_NAME);
    const cached = await cache.match(requestOrUrl);
    if (!cached) return null;
    if (await readResponseSize(cached) > MAX_ARTWORK_ENTRY_BYTES) {
      await cache.delete(requestOrUrl);
      return null;
    }

    const now = Date.now();
    const lastUsed = Number(cached.headers.get(LAST_USED_HEADER)) || 0;
    if (now - lastUsed >= 60 * 1000) {
      const headers = new Headers(cached.headers);
      headers.set(LAST_USED_HEADER, String(now));
      await cache.put(requestOrUrl, new Response(cached.clone().body, {
        status: cached.status,
        statusText: cached.statusText,
        headers,
      })).catch(() => {});
    }
    return cached;
  } catch {
    return null;
  }
}

export async function putArtworkCacheResponse(requestOrUrl, response, {
  maxBytes = MAX_ARTWORK_ENTRY_BYTES,
} = {}) {
  const storage = getCacheStorage();
  if (!storage || !response?.ok || response.type === "opaque") return false;

  const contentType = response.headers.get("Content-Type") || "";
  if (!contentType.toLowerCase().startsWith("image/")) return false;

  try {
    const bytes = await readResponseSize(response);
    if (!bytes || bytes > Math.min(maxBytes, MAX_ARTWORK_ENTRY_BYTES)) return false;

    const budget = await getArtworkBudgetBytes();
    if (bytes > budget) return false;

    const cache = await storage.open(ARTWORK_CACHE_NAME);
    const headers = new Headers(response.headers);
    const now = Date.now();
    if (!headers.has(CACHED_AT_HEADER)) headers.set(CACHED_AT_HEADER, String(now));
    headers.set(LAST_USED_HEADER, String(now));
    headers.set("Content-Length", String(bytes));
    headers.set(CACHED_SIZE_HEADER, String(bytes));

    await cache.put(requestOrUrl, new Response(response.clone().body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    }));
    await trimArtworkCache(cache, budget, typeof requestOrUrl === "string" ? requestOrUrl : requestOrUrl.url);
    return true;
  } catch {
    // Quota, private-browsing, or CacheStorage failures must never break playback.
    return false;
  }
}

export async function deleteArtworkCacheResponse(requestOrUrl) {
  const storage = getCacheStorage();
  if (!storage) return false;
  try {
    const cache = await storage.open(ARTWORK_CACHE_NAME);
    return await cache.delete(requestOrUrl);
  } catch {
    return false;
  }
}
