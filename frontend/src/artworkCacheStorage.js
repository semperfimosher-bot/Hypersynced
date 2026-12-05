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

function readStoredArtworkSize(response) {
  const raw = response.headers.get(CACHED_SIZE_HEADER);
  if (raw == null) return MAX_ARTWORK_ENTRY_BYTES + 1;
  const size = Number(raw);
  return Number.isSafeInteger(size) && size >= 0
    ? size
    : MAX_ARTWORK_ENTRY_BYTES + 1;
}

async function trimArtworkCache(cache, budgetBytes, keepUrl = null) {
  const requests = await cache.keys();
  const entries = [];
  let totalBytes = 0;

  for (const request of requests) {
    const response = await cache.match(request);
    if (!response) continue;
    const bytes = readStoredArtworkSize(response);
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

    let response = cached;
    const storedSize = cached.headers.get(CACHED_SIZE_HEADER);
    if (storedSize == null) {
      // Upgrade older entries using a bounded read of the actual body. Do not
      // clone a stream here: tee() can buffer the unconsumed branch in memory.
      let bytes;
      try {
        bytes = await readBoundedResponse(cached, MAX_ARTWORK_ENTRY_BYTES);
      } catch {
        await cache.delete(requestOrUrl);
        return null;
      }
      if (!bytes.byteLength) {
        await cache.delete(requestOrUrl);
        return null;
      }
      const headers = new Headers(cached.headers);
      headers.set("Content-Length", String(bytes.byteLength));
      headers.set(CACHED_SIZE_HEADER, String(bytes.byteLength));
      response = new Response(bytes, {
        status: cached.status,
        statusText: cached.statusText,
        headers,
      });
      await cache.put(requestOrUrl, response.clone()).catch(() => {});
    } else {
      const size = Number(storedSize);
      if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_ARTWORK_ENTRY_BYTES) {
        await cache.delete(requestOrUrl);
        return null;
      }
    }

    const now = Date.now();
    const lastUsed = Number(response.headers.get(LAST_USED_HEADER)) || 0;
    if (now - lastUsed >= 60 * 1000) {
      const headers = new Headers(response.headers);
      headers.set(LAST_USED_HEADER, String(now));
      const refreshed = new Response(response.clone().body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
      await cache.put(requestOrUrl, refreshed.clone()).catch(() => {});
      response = refreshed;
    }
    return response;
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
    const allowedBytes = Math.min(maxBytes, MAX_ARTWORK_ENTRY_BYTES);
    // Consume the original stream with a hard bound. Cloning before this read
    // would tee the body and could buffer the unread branch without a limit.
    const bytes = await readBoundedResponse(response, allowedBytes);
    if (!bytes.byteLength) return false;

    const budget = await getArtworkBudgetBytes();
    if (bytes.byteLength > budget) return false;

    const cache = await storage.open(ARTWORK_CACHE_NAME);
    const headers = new Headers(response.headers);
    const now = Date.now();
    if (!headers.has(CACHED_AT_HEADER)) headers.set(CACHED_AT_HEADER, String(now));
    headers.set(LAST_USED_HEADER, String(now));
    headers.set("Content-Length", String(bytes.byteLength));
    headers.set(CACHED_SIZE_HEADER, String(bytes.byteLength));

    await cache.put(requestOrUrl, new Response(bytes, {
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
