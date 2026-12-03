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
  let imageRequests = 0;
  globalThis.Image = class FakeImage {
    set src(_value) { imageRequests += 1; }
  };
  t.after(() => {
    if (originalImage === undefined) delete globalThis.Image;
    else globalThis.Image = originalImage;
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
});
