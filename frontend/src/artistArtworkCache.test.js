import test from "node:test";
import assert from "node:assert/strict";
import { artistArtworkCacheKey, readArtistArtworkCache, writeArtistArtworkCache } from "./artistArtworkCache.js";

test("artist artwork persists by account and hydrates immediately on return", () => {
  const original = globalThis.localStorage;
  const values = new Map();
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
  try {
    const artwork = { [artistArtworkCacheKey("Test Artist")]: "https://cdn.example/artist.jpg" };
    assert.equal(writeArtistArtworkCache("user-1", artwork, 1000), true);
    assert.deepEqual(readArtistArtworkCache("user-1", 2000), artwork);
    assert.deepEqual(readArtistArtworkCache("user-2", 2000), {});
    assert.deepEqual(readArtistArtworkCache("user-1", 31 * 24 * 60 * 60 * 1000), {});
  } finally {
    if (original === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = original;
  }
});
