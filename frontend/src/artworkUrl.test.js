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
