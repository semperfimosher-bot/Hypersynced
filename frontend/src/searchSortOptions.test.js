import assert from "node:assert/strict";
import test from "node:test";
import { RESULTS_SORT_OPTIONS, sortResultItems } from "./sortResults.js";

test("sort options include the default Smart mode and local sorting supports requested track modes", () => {
  assert.deepEqual(RESULTS_SORT_OPTIONS.map((option) => option.label), [
    "Alphabetical", "Smart", "Recommended", "Albums", "Artists", "Recently Added",
  ]);
  const tracks = [
    { id: "new", title: "Zed", artist: "B", added_at: "2025-02-01" },
    { id: "old", title: "Alpha", artist: "A", added_at: "2025-01-01" },
  ];
  assert.deepEqual(sortResultItems(tracks, "recentlyAdded").map(t => t.id), ["new", "old"]);
  assert.deepEqual(sortResultItems(tracks, "ranked").map(t => t.id), ["new", "old"]);
  assert.deepEqual(sortResultItems(tracks, "artists").map(t => t.id), ["old", "new"]);
  assert.deepEqual(sortResultItems(tracks, "alphabetical").map(t => t.id), ["old", "new"]);
});
