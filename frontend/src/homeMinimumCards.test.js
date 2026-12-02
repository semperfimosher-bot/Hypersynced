import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("Home builds Quick Picks from suggestions, new releases, library, and recent history", async () => {
  const source = await readFile(new URL("./components/pages/HomePage.jsx", import.meta.url), "utf8");
  assert.match(source, /const homeDiscoveryPool = \[\.\.\.suggestedTracks, \.\.\.recentlyAdded, \.\.\.cachedLibraryTracks, \.\.\.recentlyPlayed\]/);
  assert.match(source, /const quickPicks = \[\.\.\.quickPickPool\.filter/);
  assert.match(source, /\.slice\(0, 6\)/);
  assert.match(source, /setCachedLibraryTracks\(tracks\)/);
});
