import assert from "node:assert/strict";
import test from "node:test";

function createCache() {
  const entries = new Map();
  return {
    async match(request) {
      const key = typeof request === "string" ? request : request.url;
      return entries.get(key)?.clone() ?? null;
    },
    async put(request, response) {
      const key = typeof request === "string" ? request : request.url;
      entries.set(key, response.clone());
    },
    async keys() { return [...entries.keys()].map((url) => new Request(url)); },
    async delete(request) {
      const key = typeof request === "string" ? request : request.url;
      return entries.delete(key);
    },
  };
}

test("artwork requests with different B2 signatures share one fetch and one object URL", async () => {
  const oldCaches = globalThis.caches;
  const oldFetch = globalThis.fetch;
  const oldLocation = globalThis.location;
  const cache = createCache();
  let fetches = 0;
  globalThis.caches = { open: async () => cache };
  globalThis.location = { href: "https://app.example/", origin: "https://app.example" };
  globalThis.fetch = async () => {
    fetches += 1;
    await new Promise((resolve) => setTimeout(resolve, 5));
    return new Response(new Uint8Array([1, 2, 3]), {
      headers: { "Content-Type": "image/webp" },
    });
  };
  try {
    const module = await import(`./artworkImageCache.js?shared=${Date.now()}`);
    const [first, second] = await Promise.all([
      module.acquireArtworkImage("https://s3.example/cover.webp?X-Amz-Signature=one&X-Amz-Expires=60"),
      module.acquireArtworkImage("https://s3.example/cover.webp?X-Amz-Signature=two&X-Amz-Expires=90"),
    ]);
    assert.equal(fetches, 1);
    assert.equal(first.url, second.url);
    assert.equal(first.direct, false);
    first.release();
    second.release();
    assert.equal(module.getArtworkImageCacheStats().entries, 1);
    module.clearArtworkImageMemory();
    const persistentHit = await module.acquireArtworkImage("https://s3.example/cover.webp?X-Amz-Signature=three&X-Amz-Expires=120");
    assert.equal(fetches, 1, "stable CacheStorage should survive a memory-cache reset");
    assert.equal(persistentHit.direct, false);
    persistentHit.release();
  } finally {
    if (oldCaches === undefined) delete globalThis.caches; else globalThis.caches = oldCaches;
    if (oldFetch === undefined) delete globalThis.fetch; else globalThis.fetch = oldFetch;
    if (oldLocation === undefined) delete globalThis.location; else globalThis.location = oldLocation;
  }
});

test("artwork falls back to native image loading when CORS fetch fails", async () => {
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("CORS"); };
  try {
    const module = await import(`./artworkImageCache.js?fallback=${Date.now()}`);
    const result = await module.acquireArtworkImage("https://cdn.example.test/cover.jpg");
    assert.equal(result.direct, true);
    assert.equal(result.url, "https://cdn.example.test/cover.jpg");
    result.release();
  } finally {
    if (oldFetch === undefined) delete globalThis.fetch; else globalThis.fetch = oldFetch;
  }
});


test("artwork fetches are concurrency-limited and retry transient API overload", async () => {
  const oldCaches = globalThis.caches;
  const oldFetch = globalThis.fetch;
  const oldLocation = globalThis.location;
  const oldSetTimeout = globalThis.setTimeout;
  const cache = createCache();
  let active = 0;
  let maximumActive = 0;
  const attempts = new Map();
  globalThis.caches = { open: async () => cache };
  globalThis.location = { href: "https://app.example/", origin: "https://app.example" };
  globalThis.setTimeout = (callback) => oldSetTimeout(callback, 0);
  globalThis.fetch = async (url) => {
    active += 1;
    maximumActive = Math.max(maximumActive, active);
    const count = (attempts.get(url) || 0) + 1;
    attempts.set(url, count);
    await new Promise((resolve) => oldSetTimeout(resolve, 3));
    active -= 1;
    if (url.endsWith("/track-0/artwork") && count === 1) {
      return new Response("busy", { status: 503, headers: { "Retry-After": "1" } });
    }
    return new Response(new Uint8Array([1, 2, 3]), {
      headers: { "Content-Type": "image/webp" },
    });
  };
  try {
    const module = await import(`./artworkImageCache.js?overload=${Date.now()}`);
    const results = await Promise.all(
      Array.from({ length: 7 }, (_, index) =>
        module.acquireArtworkImage(`https://app.example/api/catalog/tracks/track-${index}/artwork`)
      )
    );
    assert.ok(maximumActive <= 2, `expected at most 2 active fetches, got ${maximumActive}`);
    assert.equal(attempts.get("https://app.example/api/catalog/tracks/track-0/artwork"), 2);
    assert.ok(results.every((result) => result.direct === false));
    results.forEach((result) => result.release());
    module.clearArtworkImageMemory();
  } finally {
    if (oldCaches === undefined) delete globalThis.caches; else globalThis.caches = oldCaches;
    if (oldFetch === undefined) delete globalThis.fetch; else globalThis.fetch = oldFetch;
    if (oldLocation === undefined) delete globalThis.location; else globalThis.location = oldLocation;
    if (oldSetTimeout === undefined) delete globalThis.setTimeout; else globalThis.setTimeout = oldSetTimeout;
  }
});
