import assert from "node:assert/strict";
import test from "node:test";

function installFakeDocument() {
  const links = [];
  const originalDocument = globalThis.document;
  const originalLocalStorage = globalThis.localStorage;
  globalThis.document = {
    baseURI: "https://app.example/",
    head: { appendChild: (link) => links.push(link) },
    createElement: () => ({}),
  };
  globalThis.localStorage = {
    getItem: () => null,
    setItem: () => {},
  };
  return {
    links,
    restore() {
      if (originalDocument === undefined) delete globalThis.document;
      else globalThis.document = originalDocument;
      if (originalLocalStorage === undefined) delete globalThis.localStorage;
      else globalThis.localStorage = originalLocalStorage;
    },
  };
}

test("artwork warming primes connections without downloading image bytes", async (t) => {
  const fake = installFakeDocument();
  t.after(fake.restore);
  const originalImage = globalThis.Image;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(new Blob(["artwork"], { type: "image/jpeg" }), {
    status: 200,
    headers: { "Content-Type": "image/jpeg" },
  });
  let imageRequests = 0;
  globalThis.Image = class FakeImage {
    set src(_value) { imageRequests += 1; }
  };
  t.after(() => {
    if (originalImage === undefined) delete globalThis.Image;
    else globalThis.Image = originalImage;
    if (originalFetch === undefined) delete globalThis.fetch;
    else globalThis.fetch = originalFetch;
  });

  const { warmPlaylistArtwork } = await import(`./artworkWarmCache.js?prime-test=${Date.now()}`);
  const warmed = warmPlaylistArtwork([
    {
      tracks: [
        { artwork_url: "https://cdn.example/track-1.jpg" },
        { artwork_url: "https://cdn.example/track-2.jpg" },
        { artwork_url: "https://cdn.example/track-3.jpg" },
      ],
    },
    {
      artwork_urls: [
        "https://cdn.example/track-2.jpg",
        "https://images.example/track-4.jpg",
      ],
    },
  ], 4);

  assert.equal(warmed, 4);
  assert.equal(imageRequests, 0, "warming must not request image bytes");
  assert.deepEqual(fake.links.map((link) => link.rel), [
    "dns-prefetch",
    "preconnect",
    "dns-prefetch",
    "preconnect",
  ]);
  assert.deepEqual(fake.links.filter((link) => link.rel === "preconnect").map((link) => link.href), [
    "https://cdn.example",
    "https://images.example",
  ]);
  await new Promise((resolve) => setTimeout(resolve, 10));
});

test("artwork warming is a no-op when browser connection hints are unavailable", async () => {
  const originalDocument = globalThis.document;
  delete globalThis.document;
  try {
    const { warmPlaylistArtwork } = await import(`./artworkWarmCache.js?no-document=${Date.now()}`);
    assert.equal(warmPlaylistArtwork([{ artwork_url: "https://cdn.example/cover.jpg" }]), 0);
  } finally {
    if (originalDocument !== undefined) globalThis.document = originalDocument;
  }
});

test("artwork warming deduplicates origins and caps connection hints", async (t) => {
  const fake = installFakeDocument();
  t.after(fake.restore);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(new Blob(["artwork"], { type: "image/jpeg" }), {
    status: 200,
    headers: { "Content-Type": "image/jpeg" },
  });
  t.after(() => {
    if (originalFetch === undefined) delete globalThis.fetch;
    else globalThis.fetch = originalFetch;
  });
  const { warmArtworkUrls } = await import(`./artworkWarmCache.js?origin-cap=${Date.now()}`);
  warmArtworkUrls([
    "https://one.example/a.jpg",
    "https://one.example/b.jpg",
    "https://two.example/a.jpg",
    "https://three.example/a.jpg",
    "https://four.example/a.jpg",
    "https://five.example/a.jpg",
  ], 8);
  assert.equal(fake.links.filter((link) => link.rel === "preconnect").length, 4);
  await new Promise((resolve) => setTimeout(resolve, 10));
});


test("persisted playlist artwork is warmed again after twelve hours", async (t) => {
  const originalDocument = globalThis.document;
  const originalLocalStorage = globalThis.localStorage;
  const originalFetch = globalThis.fetch;
  const now = Date.now();
  const stored = [
    { url: "https://cdn.example/fresh.jpg", warmedAt: now - 60 * 60 * 1000 },
    { url: "https://cdn.example/stale.jpg", warmedAt: now - 13 * 60 * 60 * 1000 },
  ];
  globalThis.document = {
    baseURI: "https://app.example/",
    head: { appendChild: () => {} },
    createElement: () => ({}),
  };
  globalThis.localStorage = {
    getItem: () => JSON.stringify(stored),
    setItem: () => {},
  };
  const requestedUrls = [];
  globalThis.fetch = async (url) => {
    requestedUrls.push(String(url));
    return new Response(new Blob(["artwork"], { type: "image/jpeg" }), {
      status: 200,
      headers: { "Content-Type": "image/jpeg" },
    });
  };
  t.after(() => {
    if (originalDocument === undefined) delete globalThis.document;
    else globalThis.document = originalDocument;
    if (originalLocalStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = originalLocalStorage;
    if (originalFetch === undefined) delete globalThis.fetch;
    else globalThis.fetch = originalFetch;
  });

  const { warmArtworkUrls } = await import(`./artworkWarmCache.js?twelve-hour-refresh=${Date.now()}`);
  assert.equal(warmArtworkUrls([
    "https://cdn.example/fresh.jpg",
    "https://cdn.example/stale.jpg",
  ], 2), 1, "only the artwork older than twelve hours should be re-warmed");
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(requestedUrls.includes("https://cdn.example/stale.jpg"));
  assert.ok(!requestedUrls.includes("https://cdn.example/fresh.jpg"));
});


test("visible artwork warming jumps ahead of queued background artwork", async (t) => {
  const originalDocument = globalThis.document;
  const originalLocalStorage = globalThis.localStorage;
  const originalFetch = globalThis.fetch;
  const originalCaches = globalThis.caches;
  const requestedUrls = [];
  globalThis.document = { baseURI: "https://app.example/", head: { appendChild: () => {} }, createElement: () => ({}) };
  globalThis.localStorage = { getItem: () => null, setItem: () => {} };
  globalThis.caches = { open: async () => ({ match: async () => null, put: async () => {}, keys: async () => [], delete: async () => true }) };
  globalThis.fetch = async (url) => {
    requestedUrls.push(String(url));
    await new Promise((resolve) => setTimeout(resolve, 5));
    return new Response(new Blob(["artwork"], { type: "image/jpeg" }), { status: 200, headers: { "Content-Type": "image/jpeg" } });
  };
  t.after(() => {
    if (originalDocument === undefined) delete globalThis.document; else globalThis.document = originalDocument;
    if (originalLocalStorage === undefined) delete globalThis.localStorage; else globalThis.localStorage = originalLocalStorage;
    if (originalFetch === undefined) delete globalThis.fetch; else globalThis.fetch = originalFetch;
    if (originalCaches === undefined) delete globalThis.caches; else globalThis.caches = originalCaches;
  });
  const { warmArtworkUrls } = await import("./artworkWarmCache.js?priority-test");
  warmArtworkUrls(["https://cdn.example/background-1.jpg", "https://cdn.example/background-2.jpg", "https://cdn.example/background-3.jpg", "https://cdn.example/background-4.jpg"], 4, false);
  warmArtworkUrls(["https://cdn.example/visible.jpg"], 1, true);
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.ok(requestedUrls.includes("https://cdn.example/visible.jpg"));
  assert.ok(requestedUrls.indexOf("https://cdn.example/visible.jpg") < requestedUrls.indexOf("https://cdn.example/background-4.jpg"), "visible artwork should run before queued background artwork");
});


test("priority-only artwork warming drains without a background queue", async (t) => {
  const originalDocument = globalThis.document;
  const originalLocalStorage = globalThis.localStorage;
  const originalFetch = globalThis.fetch;
  const originalCaches = globalThis.caches;
  const requestedUrls = [];
  globalThis.document = { baseURI: "https://app.example/", head: { appendChild: () => {} }, createElement: () => ({}) };
  globalThis.localStorage = { getItem: () => null, setItem: () => {} };
  globalThis.caches = { open: async () => ({ match: async () => null, put: async () => {}, keys: async () => [], delete: async () => true }) };
  globalThis.fetch = async (url) => {
    requestedUrls.push(String(url));
    return new Response(new Blob(["artwork"], { type: "image/jpeg" }), { status: 200, headers: { "Content-Type": "image/jpeg" } });
  };
  t.after(() => {
    if (originalDocument === undefined) delete globalThis.document; else globalThis.document = originalDocument;
    if (originalLocalStorage === undefined) delete globalThis.localStorage; else globalThis.localStorage = originalLocalStorage;
    if (originalFetch === undefined) delete globalThis.fetch; else globalThis.fetch = originalFetch;
    if (originalCaches === undefined) delete globalThis.caches; else globalThis.caches = originalCaches;
  });
  const { warmArtworkUrls } = await import("./artworkWarmCache.js?priority-only-test");
  warmArtworkUrls(["https://cdn.example/visible-only.jpg"], 1, true);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(requestedUrls.includes("https://cdn.example/visible-only.jpg"));
});
