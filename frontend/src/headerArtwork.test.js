import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("global app header has no search field while Search page remains wired", () => {
  const app = read("./App.jsx");
  const topbar = read("./components/layout/DesktopTopbar.jsx");
  const desktopStyles = read("./styles/desktop.css");

  assert.doesNotMatch(topbar, /type=["']search["']/);
  assert.match(desktopStyles, /grid-template-columns:\s*minmax\(0, 1fr\)\s*auto;/);
  assert.doesNotMatch(app, /searchQuery=\{searchQuery\}/);
  assert.doesNotMatch(app, /updateTopbarSearch|openSearchFromTopbar/);
  assert.match(app, /<SearchPage/);
  assert.match(app, /onQueryChange=\{onQueryChange\}/);
});

test("playlist artwork requests eagerly with high priority and prewarms at high priority", () => {
  const artwork = read("./components/ui/PlaylistArtwork.jsx");
  const warmCache = read("./artworkWarmCache.js");

  assert.match(artwork, /loading = ["']eager["']/);
  assert.match(artwork, /fetchPriority = ["']high["']/);
  assert.match(warmCache, /warmArtworkUrls\(urls, limit, true\)/);
});
