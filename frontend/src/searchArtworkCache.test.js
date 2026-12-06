import assert from "node:assert/strict";
import test from "node:test";

function createMemoryCache() {
  const entries = new Map();
  return {
    entries,
    async match(request) {
      const key = typeof request === "string" ? request : request.url;
      return entries.get(key)?.clone() ?? null;
    },
    async put(request, response) {
      const key = typeof request === "string" ? request : request.url;
      entries.set(key, response.clone());
    },
    async keys() {
      return [...entries.keys()].map((url) => new Request(url));
    },
    async delete(request) {
      const key = typeof request === "string" ? request : request.url;
      return entries.delete(key);
    },
  };
}

test("search artwork is stored and reused from CacheStorage without IndexedDB", async () => {
  const originalCaches = globalThis.caches;
  const originalFetch = globalThis.fetch;
  const originalIndexedDB = globalThis.indexedDB;
  const cache = createMemoryCache();
  let fetches = 0;
  globalThis.caches = { open: async () => cache };
  globalThis.fetch = async () => {
    fetches += 1;
    return new Response(new Uint8Array([1, 2, 3]), {
      headers: { "Content-Type": "image/webp", "Content-Length": "3" },
    });
  };
  delete globalThis.indexedDB;

  try {
    const artwork = await import(`./searchArtworkCache.js?cache-test=${Date.now()}`);
    const first = await artwork.refreshSearchArtwork("https://cdn.example.test/cover.webp");
    assert.equal(first.size, 3);
    assert.equal(fetches, 1);

    const cached = await artwork.getSearchArtwork("https://cdn.example.test/cover.webp");
    assert.equal(cached.blob.size, 3);
    assert.equal(cached.blob.type, "image/webp");
    assert.equal(cached.stale, false);
    assert.equal(fetches, 1);
    assert.equal(cache.entries.size, 1);
  } finally {
    if (originalCaches === undefined) delete globalThis.caches;
    else globalThis.caches = originalCaches;
    if (originalFetch === undefined) delete globalThis.fetch;
    else globalThis.fetch = originalFetch;
    if (originalIndexedDB !== undefined) globalThis.indexedDB = originalIndexedDB;
  }
});

test("artwork cache skips oversized entries and tolerates unavailable CacheStorage", async () => {
  const originalCaches = globalThis.caches;
  const cache = createMemoryCache();
  globalThis.caches = { open: async () => cache };
  try {
    const storage = await import(`./artworkCacheStorage.js?limit-test=${Date.now()}`);
    const oversized = new Response(new Uint8Array(3 * 1024 * 1024), {
      headers: { "Content-Type": "image/jpeg" },
    });
    assert.equal(await storage.putArtworkCacheResponse("https://cdn.example.test/large.jpg", oversized, { maxBytes: 1024 }), false);
    assert.equal(cache.entries.size, 0);

    delete globalThis.caches;
    assert.equal(await storage.getArtworkCacheResponse("https://cdn.example.test/large.jpg"), null);
    assert.equal(await storage.putArtworkCacheResponse("https://cdn.example.test/large.jpg", oversized), false);
  } finally {
    if (originalCaches === undefined) delete globalThis.caches;
    else globalThis.caches = originalCaches;
  }
});


test("concurrent requests for the same artwork share one network fetch", async () => {
  const originalCaches = globalThis.caches;
  const originalFetch = globalThis.fetch;
  const originalIndexedDB = globalThis.indexedDB;
  const cache = createMemoryCache();
  let fetches = 0;
  globalThis.caches = { open: async () => cache };
  globalThis.fetch = async () => {
    fetches += 1;
    await new Promise((resolve) => setTimeout(resolve, 10));
    return new Response(new Uint8Array([4, 5, 6]), {
      headers: { "Content-Type": "image/jpeg" },
    });
  };
  delete globalThis.indexedDB;

  try {
    const artwork = await import(`./searchArtworkCache.js?concurrent-test=${Date.now()}`);
    const url = "https://cdn.example.test/shared-cover.jpg";
    const [first, second, third] = await Promise.all([
      artwork.refreshSearchArtwork(url),
      artwork.refreshSearchArtwork(url),
      artwork.refreshSearchArtwork(url),
    ]);
    assert.equal(fetches, 1);
    assert.equal(first.size, 3);
    assert.equal(second.size, 3);
    assert.equal(third.size, 3);
  } finally {
    if (originalCaches === undefined) delete globalThis.caches;
    else globalThis.caches = originalCaches;
    if (originalFetch === undefined) delete globalThis.fetch;
    else globalThis.fetch = originalFetch;
    if (originalIndexedDB !== undefined) globalThis.indexedDB = originalIndexedDB;
  }
});


test("search artwork rejects oversized streaming bodies without Content-Length before buffering them", async () => {
  const originalCaches = globalThis.caches;
  const originalFetch = globalThis.fetch;
  const cache = createMemoryCache();
  globalThis.caches = { open: async () => cache };
  let chunksRead = 0;
  globalThis.fetch = async () => new Response(new ReadableStream({
    pull(controller) {
      if (chunksRead >= 9) { controller.close(); return; }
      chunksRead += 1;
      controller.enqueue(new Uint8Array(256 * 1024));
    },
  }), { headers: { "Content-Type": "image/jpeg" } });
  try {
    const artwork = await import(`./searchArtworkCache.js?bounded-body=${Date.now()}`);
    assert.equal(await artwork.refreshSearchArtwork("https://cdn.example.test/oversized.jpg"), null);
    assert.ok(chunksRead <= 9, "the reader must stop at the 2 MiB artwork limit");
    assert.equal(cache.entries.size, 0);
  } finally {
    if (originalCaches === undefined) delete globalThis.caches;
    else globalThis.caches = originalCaches;
    if (originalFetch === undefined) delete globalThis.fetch;
    else globalThis.fetch = originalFetch;
  }
});


test("artwork cache rejects bodies that exceed the hard limit despite a false small Content-Length", async () => {
  const originalCaches = globalThis.caches;
  const cache = createMemoryCache();
  globalThis.caches = { open: async () => cache };
  let chunksRead = 0;
  let cancelled = false;
  const response = new Response(new ReadableStream({
    pull(controller) {
      if (chunksRead >= 14) { controller.close(); return; }
      chunksRead += 1;
      controller.enqueue(new Uint8Array(1024 * 1024));
    },
    cancel() { cancelled = true; },
  }, { highWaterMark: 0 }), { headers: { "Content-Type": "image/jpeg", "Content-Length": "1" } });
  try {
    const storage = await import(`./artworkCacheStorage.js?false-length=${Date.now()}`);
    assert.equal(await storage.putArtworkCacheResponse("https://cdn.example.test/false-length.jpg", response), false);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(cancelled, true, "the oversized response stream must be cancelled at the entry ceiling");
    assert.ok(chunksRead < 14, "the reader must stop before consuming the entire oversized body");
    assert.equal(cache.entries.size, 0);
  } finally {
    if (originalCaches === undefined) delete globalThis.caches;
    else globalThis.caches = originalCaches;
  }
});
