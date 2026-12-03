import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("artist statistic cards open dedicated detail views", () => {
  const page = read("./components/pages/ArtistProfilePage.jsx");

  for (const view of ["listeners", "followers", "plays", "songs"]) {
    assert.match(page, new RegExp(`setStatsPage\\(["']${view}["']\\)`));
    assert.match(page, new RegExp(`${view}:\\s*["']`));
  }
  assert.match(page, /Back to artist/);
  assert.match(page, /sort\(\(left, right\)/);
});

test("artist detail views use live follower and listener endpoints", () => {
  const api = read("./artistApi.js");
  const page = read("./components/pages/ArtistProfilePage.jsx");

  assert.match(api, /\/artists\/.*\/followers/);
  assert.match(api, /\/artists\/.*\/listeners/);
  assert.match(page, /getArtistFollowers/);
  assert.match(page, /getArtistListeners/);
  assert.match(page, /statsData\.visible_count/);
  assert.match(page, /Only public profile data is shown here/);
  assert.doesNotMatch(page, /additional accounts not publicly listed/i);
});
