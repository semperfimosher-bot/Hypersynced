import { readBoundedResponse } from "./boundedResponse.js";
import {
  deleteArtworkCacheResponse,
  getArtworkCacheResponse,
  putArtworkCacheResponse,
} from "./artworkCacheStorage.js";

const REVALIDATE_MS = 12 * 60 * 60 * 1000;
const MAX_SEARCH_ARTWORK_BYTES = 2 * 1024 * 1024;
const MAX_CACHED_ARTWORK_BYTES = 12 * 1024 * 1024;
const inflight = new Map();

async function getLegacyArtwork(url) {
  if (!globalThis.indexedDB || typeof indexedDB.databases !== "function") return null;
  try {
    const databases = await indexedDB.databases();
    if (!databases.some((database) => database.name === "hs-search-art")) return null;
  } catch {
    return null;
  }
  return new Promise((resolve) => {
    let request;
    try {
      request = indexedDB.open("hs-search-art", 1);
    } catch {
      resolve(null);
      return;
    }
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains("imgs")) {
        request.result.createObjectStore("imgs", { keyPath: "url" });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("imgs")) {
        db.close();
        resolve(null);
        return;
      }
      const tx = db.transaction("imgs", "readonly");
      const getRequest = tx.objectStore("imgs").get(url);
      getRequest.onsuccess = () => resolve(getRequest.result || null);
      getRequest.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
    };
    request.onerror = () => resolve(null);
  });
}

async function deleteLegacyArtwork(url) {
  if (!globalThis.indexedDB) return;
  await new Promise((resolve) => {
    let request;
    try {
      request = indexedDB.open("hs-search-art", 1);
    } catch {
      resolve();
      return;
    }
    request.onsuccess = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("imgs")) {
        db.close();
        resolve();
        return;
      }
      const tx = db.transaction("imgs", "readwrite");
      tx.objectStore("imgs").delete(url);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = tx.onabort = () => { db.close(); resolve(); };
    };
    request.onerror = () => resolve();
  });
}

export async function getSearchArtwork(url) {
  if (!url) return null;
  const response = await getArtworkCacheResponse(url);
  if (response) {
    try {
      const bytes = await readBoundedResponse(response, MAX_CACHED_ARTWORK_BYTES);
      if (!bytes.byteLength) return null;
      const blob = new Blob([bytes], { type: response.headers.get("Content-Type") || "image/jpeg" });
      const saved = Number(response.headers.get("X-Hypersynced-Cached-At")) || Date.now();
      return { blob, stale: Date.now() - saved > REVALIDATE_MS };
    } catch {
      await deleteArtworkCacheResponse(url);
      return null;
    }
  }

  // One-time compatibility path: move artwork saved by older app builds out
  // of IndexedDB and into the dedicated CacheStorage artwork cache.
  const legacy = await getLegacyArtwork(url);
  if (!legacy?.blob) return null;
  await putArtworkCacheResponse(url, new Response(legacy.blob, {
    headers: { "Content-Type": legacy.blob.type || "image/jpeg" },
  }), { maxBytes: MAX_SEARCH_ARTWORK_BYTES });
  void deleteLegacyArtwork(url);
  return { blob: legacy.blob, stale: Date.now() - Number(legacy.saved || 0) > REVALIDATE_MS };
}

export async function refreshSearchArtwork(url) {
  if (!url) return null;
  if (inflight.has(url)) return inflight.get(url);
  const task = (async () => {
    try {
      const response = await fetch(url, { cache: "default", credentials: "omit" });
      if (!response.ok || !response.headers.get("content-type")?.toLowerCase().startsWith("image/")) return null;
      const bytes = await readBoundedResponse(response, MAX_SEARCH_ARTWORK_BYTES);
      if (!bytes.byteLength) return null;
      const blob = new Blob([bytes], { type: response.headers.get("Content-Type") || "image/jpeg" });
      await putArtworkCacheResponse(url, new Response(blob, {
        headers: {
          "Content-Type": blob.type || response.headers.get("Content-Type") || "image/jpeg",
          "Content-Length": String(blob.size),
          ...(response.headers.get("ETag") ? { ETag: response.headers.get("ETag") } : {}),
          ...(response.headers.get("Last-Modified") ? { "Last-Modified": response.headers.get("Last-Modified") } : {}),
        },
      }), { maxBytes: MAX_SEARCH_ARTWORK_BYTES });
      return blob;
    } catch {
      // Direct image rendering remains the fallback when CacheStorage is unavailable.
      return null;
    } finally {
      inflight.delete(url);
    }
  })();
  inflight.set(url, task);
  return task;
}
