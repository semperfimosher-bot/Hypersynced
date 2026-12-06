import assert from "node:assert/strict";
import test from "node:test";
import { resolveArtworkUrl } from "./artworkUrl.js";

test("cached track artwork rebuilds expired signed URLs from stable track IDs", () => {
  assert.equal(
    resolveArtworkUrl({
      id: "track-123",
      title: "Song",
      artist: "Artist",
      duration_seconds: 180,
      artwork_url: "https://storage.example/art.jpg?X-Amz-Signature=expired",
    }),
    "/api/catalog/tracks/track-123/artwork",
  );
});

test("track artwork resolves by track ID even when a cached history entry omitted artwork_url", () => {
  assert.equal(
    resolveArtworkUrl({ id: "track-456", title: "Song", artist: "Artist", duration_seconds: 180, artwork_url: "/api/catalog/tracks/track-456/artwork" }),
    "/api/catalog/tracks/track-456/artwork",
  );
  assert.equal(resolveArtworkUrl({ id: "track-789" }), null);
  assert.equal(resolveArtworkUrl({ id: "track-789", title: "Song", artist: "Artist", duration_seconds: 180 }), "/api/catalog/tracks/track-789/artwork");
  assert.equal(
    resolveArtworkUrl({ id: "album-1", title: "Album", artist: "Artist", artwork_url: "https://images.example/album.jpg" }),
    "https://images.example/album.jpg",
  );
  assert.equal(
    resolveArtworkUrl({ id: "album-2", title: "Album", artist: "Artist" }),
    null,
  );
  assert.equal(
    resolveArtworkUrl({ id: "playlist-1", title: "Playlist", artwork_url: "https://images.example/cover.jpg" }),
    "https://images.example/cover.jpg",
  );
});


test("controlled pages resolve track artwork through the offline-first service-worker route", () => {
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { serviceWorker: { controller: {} } } });
  try {
    assert.equal(
      resolveArtworkUrl({
        id: "track-offline",
        title: "Song",
        duration_seconds: 180,
        artwork_version: "cover-v2",
        artwork_url: "https://storage.example/art.jpg?X-Amz-Signature=expired",
      }),
      "/__hypersync/artwork/track-offline?v=cover-v2",
    );
  } finally {
    if (originalNavigator) Object.defineProperty(globalThis, "navigator", originalNavigator);
    else delete globalThis.navigator;
  }
});


test("fresh artwork delivery URLs travel through stable service-worker routes", () => {
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { serviceWorker: { controller: {} } } });
  try {
    const result = resolveArtworkUrl({
      id: "track-batch", title: "Song", artist: "Artist", duration_seconds: 180,
      artwork_version: "cover-v3", artwork_url: "/api/catalog/tracks/track-batch/artwork",
      artwork_source_url: "https://storage.example/art.jpg?X-Amz-Signature=fresh",
      artwork_source_expires_at: Math.floor(Date.now() / 1000) + 600,
    });
    assert.ok(result.startsWith("/__hypersync/artwork/track-batch?v=cover-v3&src="));
    assert.ok(result.includes("&exp="));
    assert.ok(decodeURIComponent(result).includes("https://storage.example/art.jpg"));
  } finally {
    if (originalNavigator) Object.defineProperty(globalThis, "navigator", originalNavigator);
    else delete globalThis.navigator;
  }
});

test("track records with permanent external artwork URLs keep the stable track route", () => {
  assert.equal(resolveArtworkUrl({ id: "track-external", title: "Song", duration_seconds: 180, artwork_url: "https://images.example/permanent.jpg" }), "/api/catalog/tracks/track-external/artwork");
});

test("uncontrolled guest pages use versioned stable API routes instead of temporary signed URLs", () => {
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  try {
    delete globalThis.navigator;
    const result = resolveArtworkUrl({
      id: "guest-track", title: "Song", duration_seconds: 180,
      artwork_version: "cover-v9",
      artwork_url: "https://storage.example/art.jpg?X-Amz-Signature=fresh",
      artwork_source_url: "https://storage.example/art.jpg?X-Amz-Signature=fresh",
      artwork_source_expires_at: Math.floor(Date.now() / 1000) + 600,
    });
    assert.equal(result, "/api/catalog/tracks/guest-track/artwork?v=cover-v9");
    assert.ok(!result.includes("X-Amz-Signature"));
  } finally {
    if (originalNavigator) Object.defineProperty(globalThis, "navigator", originalNavigator);
    else delete globalThis.navigator;
  }
});
