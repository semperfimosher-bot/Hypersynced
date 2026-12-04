import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const searchPageSource = readFileSync(
  new URL("./components/pages/SearchPage.jsx", import.meta.url),
  "utf8",
);
const openHandlerStart = searchPageSource.indexOf("function openSearchPlaylist(playlistSeed)");
const openHandlerEnd = searchPageSource.indexOf("\n\n\nfunction playOpenedPlaylist(", openHandlerStart);
const openHandler = searchPageSource.slice(openHandlerStart, openHandlerEnd);

test("search playlist navigation renders the shell before awaiting playlist data", () => {
  assert.ok(openHandlerStart >= 0 && openHandlerEnd > openHandlerStart);
  assert.ok(
    openHandler.indexOf("setOpenedPlaylist(shell)") < openHandler.indexOf("getPlaylist(playlistId"),
    "The playlist shell must be committed before the playlist request starts.",
  );
  assert.match(openHandler, /searchPlaylistCache\.get\(cacheKey\)/);
});

test("search playlist hydration loads 200 tracks initially and defers genre pages until the bottom", () => {
  assert.match(openHandler, /limit:\s*200,\s*offset:\s*0/);
  assert.match(openHandler, /pageOffsets\.slice\(index,\s*index\s*\+\s*5\)/);
  assert.match(openHandler, /tracks:\s*\[\s*\.\.\.hydrated\.tracks,[\s\S]*?pages\.flatMap/);
  assert.match(openHandler, /searchPlaylistCache\.set\(cacheKey,\s*hydrated\)/);
  assert.match(openHandler, /firstPage\?\.generated_kind === "genre"/);
  assert.match(searchPageSource, /playlistMoreSentinelRef/);
});

test("playlist fetches are deduplicated and stale responses are guarded", () => {
  assert.match(openHandler, /searchPlaylistRequests\.get\(cacheKey\)/);
  assert.match(openHandler, /searchPlaylistRequests\.set\(cacheKey,\s*request\)/);
  assert.match(openHandler, /openedPlaylistIdRef\.current === key/);
  assert.match(searchPageSource, /openSearchPlaylist\(playlist\)/);
});


test("search playlist cache is persistent and warmed before opening", () => {
  assert.match(searchPageSource, /getCachedPlaylistAsync/);
  assert.match(searchPageSource, /searchPlaylistCache\.set\(cacheKey/);
  assert.match(searchPageSource, /setCachedPlaylist\(offlineOwnerKey, hydrated\)/);
});


test("search playlist prewarms artwork from cached and hydrated tracks", () => {
  assert.match(searchPageSource, /warmTrackArtwork\(cachedPlaylist\.tracks\)/);
  assert.match(searchPageSource, /warmTrackArtwork\(cached\.tracks\)/);
  assert.match(searchPageSource, /warmTrackArtwork\(hydrated\.tracks\)/);
  assert.match(searchPageSource, /warmTrackArtwork\(rows\)/);
  assert.match(openHandler, /warmPlaylistAudio\(shell\.tracks\)/);
  assert.match(searchPageSource, /hs-playlist-loading-rows/);
});


test("opened playlist track rows omit the redundant far-right playlist label and album column", () => {
  const rowsStart = searchPageSource.indexOf("filteredOpenedPlaylistTracks.map(");
  const rowsEnd = searchPageSource.indexOf("</section>", rowsStart);
  assert.ok(rowsStart >= 0 && rowsEnd > rowsStart);
  const playlistRows = searchPageSource.slice(rowsStart, rowsEnd);
  assert.doesNotMatch(
    playlistRows,
    /hs-search-track__signals/,
    "Opened playlist rows must not render the redundant signal column.",
  );
  assert.match(playlistRows, /hs-search-track--playlist-download/);
});


test("opened in-playlist rows forcibly hide the far-right playlist signal label", async () => {
  const { readFile } = await import("node:fs/promises");
  const searchStyles = await readFile(
    new URL("./styles/search.css", import.meta.url),
    "utf8",
  );
  assert.match(
    searchStyles,
    /\.hs-search-track--playlist-download\s+\.hs-search-track__signals\s*\{[^}]*display:\s*none\s*!important/s,
  );
});


test("search playlist rows omit the download square and retain library membership", async () => {
  const { readFile } = await import("node:fs/promises");
  const searchPage = await readFile(new URL("./components/pages/SearchPage.jsx", import.meta.url), "utf8");
  const searchStyles = await readFile(new URL("./styles/search.css", import.meta.url), "utf8");
  assert.doesNotMatch(searchPage, /hs-search-playlist-download-button/);
  assert.match(searchPage, /hs-search-playlist-library-label/);
  assert.doesNotMatch(searchStyles, /\\.hs-search-playlist-result-row[\\s\\S]*?\\.hs-search-playlist-download-button/);
});
test("search track rows replace duration with a download check for downloaded tracks", async () => {
  const { readFile } = await import("node:fs/promises");
  const searchPage = await readFile(new URL("./components/pages/SearchPage.jsx", import.meta.url), "utf8");
  assert.match(searchPage, /downloadedTrackIds\.has\(String\(track\.id\)\)/);
  assert.match(searchPage, /hs-search-track-download-check/);
});
