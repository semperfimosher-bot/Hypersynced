import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("./styles/search.css", import.meta.url), "utf8");
const sharedRows = readFileSync(new URL("./styles/surfaceConsistency.css", import.meta.url), "utf8");
const player = readFileSync(new URL("./components/player/PlayerBar.jsx", import.meta.url), "utf8");

test("mobile search filters are restricted to All, Playlists, Artists, People", () => {
  assert.match(css, /@media\s*\(max-width:\s*767px\)[\s\S]*?button\[data-filter="albums"\][\s\S]*?button\[data-filter="collaborations"\][\s\S]*?button\[data-filter="tracks"\][\s\S]*?display:\s*none\s*!important/);
});

test("mobile Search and Library rows use one desktop-matched horizontal row system", () => {
  assert.match(sharedRows, /MOBILE NORMAL ROW SYSTEM[\s\S]*?grid-template-columns:\s*46px\s+minmax\(0,\s*1fr\)\s+29px\s*!important/);
  assert.match(sharedRows, /MOBILE NORMAL ROW SYSTEM[\s\S]*?hs-search-track__art[\s\S]*?width:\s*46px\s*!important/);
  assert.match(sharedRows, /MOBILE NORMAL ROW SYSTEM[\s\S]*?hs-search-track__copy[\s\S]*?grid-column:\s*2\s*!important/);
  assert.match(sharedRows, /MOBILE NORMAL ROW SYSTEM[\s\S]*?white-space:\s*nowrap\s*!important/);
  assert.match(sharedRows, /MOBILE NORMAL ROW SYSTEM[\s\S]*?border-radius:\s*6px\s*!important/);
  assert.match(sharedRows, /clip-path:\s*polygon\(0 10%, 100% 50%, 0 90%\)\s*!important/);
  assert.match(sharedRows, /MOBILE NORMAL ROW SYSTEM[\s\S]*?grid-template-columns:\s*46px\s+minmax\(0,\s*1fr\)\s+29px\s+30px\s*!important/);
  assert.match(sharedRows, /hs-library-page \.hs-search-track--playlist-download[\s\S]*grid-column:\s*4\s*!important/);
  assert.doesNotMatch(sharedRows, /MOBILE ROW RESTORE|ENTITY ROW TEXT FIX|width:\s*calc\(100%\s*\+\s*300px\)/);
});

test("mobile player swipes skip tracks in both directions", () => {
  assert.match(player, /onPointerDownCapture/);
  assert.match(player, /onPointerUp/);
  assert.match(player, /if\s*\(dx\s*<\s*0\)\s*handleNext\(\);\s*else\s*handlePrevious\(\);/);
  assert.match(css, /\.player-bar\s*\{\s*touch-action:\s*pan-y;/);
});

test("desktop opened-playlist tracks keep all seven controls in one fixed-height row", () => {
  assert.match(css, /hs-search-track-list > \.hs-search-track--playlist-download[\s\S]*?grid-template-columns:[\s\S]*?24px 40px minmax\(0, 1fr\) minmax\(72px, 112px\) 34px 28px 26px[\s\S]*?height:\s*58px !important/);
});

test("Search playlist tracks use animated bars only and never render play-triangle fallbacks", () => {
  const search = readFileSync(new URL("./components/pages/SearchPage.jsx", import.meta.url), "utf8");
  assert.match(search, /isCurrentTrack && currentTrackIsPlaying \? <PlayingIndicator \/> : null/);
  assert.doesNotMatch(search, /<span className="hs-search-track__play">[\\s\\S]{0,240}?name="play"/);
  assert.match(css, /hs-search-track--playlist-download\.is-playing-track \.hs-search-track__play > svg[\s\S]*?display:\s*none !important/);
  assert.match(css, /hs-search-track--playlist-download\.is-playing-track \.hs-playing-indicator[\s\S]*?display:\s*flex !important/);
});


test("Library remounts at login and logout account boundaries", () => {
  const app = readFileSync(new URL("./App.jsx", import.meta.url), "utf8");
  assert.match(app, /<LibraryPage[\s\S]{0,500}?key=\{String\(currentUser\?\.id \?\? currentUser\?\.username \?\? "guest"\)/);
});

test("Library playlist tracks place duration before the download square and play control", () => {
  assert.match(css, /Library playlist detail: six visible columns; duration, download, then play[\s\S]*?hs-search-track--playlist-download\.hs-library-track-row[\s\S]*?grid-template-columns:\s*20px 40px minmax\(0, 1fr\) 44px 24px 26px/);
  assert.match(css, /hs-search-track--playlist-download \.hs-search-track__duration[\s\S]*?grid-column:\s*4[\s\S]*?grid-row:\s*1/);
  assert.match(css, /Library playlist detail: align the leading edge of every duration value[\s\S]*?justify-self:\s*start !important[\s\S]*?text-align:\s*left !important[\s\S]*?font-variant-numeric:\s*tabular-nums/);
  assert.match(css, /hs-search-track--playlist-download \.hs-search-track__download[\s\S]*?grid-column:\s*5[\s\S]*?grid-row:\s*1/);
  assert.match(css, /hs-search-track--playlist-download \.hs-search-track__play[\s\S]*?grid-column:\s*6[\s\S]*?grid-row:\s*1/);
  assert.match(css, /hs-library-page \.hs-search-track--playlist-download\.is-playing-track \.hs-search-track__play > svg[\s\S]*?display:\s*none !important/);
});;


test("Library and Artist rows use animated bars as the only playback indicator", () => {
  const library = readFileSync(new URL("./components/pages/LibraryPage.jsx", import.meta.url), "utf8");
  const artist = readFileSync(new URL("./components/pages/ArtistProfilePage.jsx", import.meta.url), "utf8");
  const styles = readFileSync(new URL("./styles/search.css", import.meta.url), "utf8");
  assert.match(library, /<PlayingIndicator \/>/);
  assert.match(artist, /<PlayingIndicator \/>/);
  assert.match(styles, /hs-library-page \.hs-search-track--playlist-download \.hs-search-track__download[\s\S]*?display:\s*none !important/);
  assert.match(styles, /hs-artist-profile-page \.hs-search-track__play/);
});


test(
  "renders every smart playlist query through the normal playlist index",
  () => {
    const source = readFileSync(new URL("./components/pages/SearchPage.jsx", import.meta.url), "utf8");
    assert.ok(source.includes("const showGeneratedSmartPlaylist ="));
    assert.ok(source.includes("looksLikeSmartPlaylistQuery(normalizedQuery)"));
    assert.ok(source.includes("hs-search-generated-smart-playlist"));
    assert.ok(source.includes("showGeneratedSmartPlaylist) ? ("));
    assert.doesNotMatch(source, /hs-search-generated-playlist__hero/);
    assert.doesNotMatch(source, /hs-search-generated-playlist__tracks/);
  },
);


test("Search typing suggestions refresh when the active Library cache is populated", () => {
  const cache = readFileSync(new URL("./libraryCache.js", import.meta.url), "utf8");
  const search = readFileSync(new URL("./components/pages/SearchPage.jsx", import.meta.url), "utf8");
  assert.match(cache, /dispatchEvent\(new CustomEvent\("hypersynced:library-updated"/);
  assert.match(search, /getCachedLibraryAsync\(offlineOwnerKey\)/);
  assert.match(search, /addEventListener\("hypersynced:library-updated", handleLibraryUpdated\)/);
  assert.match(search, /removeEventListener\("hypersynced:library-updated", handleLibraryUpdated\)/);
  assert.match(search, /setLibrarySuggestionItems\(\[\.\.\.suggestions\.values\(\)\]\)/);
});


test("Search playlist rows provide Add to Library without a Download square", async () => {
  const search = readFileSync(new URL("./components/pages/SearchPage.jsx", import.meta.url), "utf8");
  const styles = readFileSync(new URL("./styles/search.css", import.meta.url), "utf8");
  assert.match(search, /hs-search-playlist-library-button/);
  assert.match(search, /await savePlaylist\(playlist\.id\)/);
  assert.doesNotMatch(search, /hs-search-playlist-download-button/);
  assert.doesNotMatch(search, /downloadPlaylistByIdForOffline\(playlist\.id, currentUser/);
  assert.doesNotMatch(styles, /Every Search playlist row exposes separate Library and offline actions/);
});
test("Library cached playlists hydrate before pending server membership reconciliation", async () => {
  const library = readFileSync(new URL("./components/pages/LibraryPage.jsx", import.meta.url), "utf8");
  const hydration = library.indexOf("Restore IndexedDB-only snapshots before checking the server.");
  const reconciliation = library.indexOf("Replay pending membership changes in the background.");
  assert.ok(hydration >= 0 && reconciliation > hydration);
  assert.match(library, /void Promise\.allSettled\(/);
  assert.doesNotMatch(library, /await Promise\.allSettled\(\s*pendingChanges/);
});


test("mobile PWA playlist rows remove square controls but preserve downloaded checks and playing bars", () => {
  const library = readFileSync(new URL("./components/pages/LibraryPage.jsx", import.meta.url), "utf8");
  assert.match(library, /playlistIsPlaying[\s\S]*?player\.getState\(\)\?\.sourcePlaylistId/);
  assert.match(library, /playlistIsPlaying \? <span className="hs-library-playlist-playing-indicator"><PlayingIndicator \/><\/span> : null/);
  assert.match(sharedRows, /Mobile PWA rows: remove legacy control squares[\s\S]*?hs-library-playlist-download-control[\s\S]*?display:\s*none !important/);
  assert.match(sharedRows, /hs-library-page \.hs-library-playlist-row \.hs-search-track__play[\s\S]*?border:\s*0 !important[\s\S]*?background:\s*transparent !important/);
  assert.match(sharedRows, /hs-library-page \.hs-library-playlist-row \.hs-search-track__duration[\s\S]*?left:\s*-22px !important/);
});

test("mobile Search playlist rows show duration and keep Library status beside track count", () => {
  const search = readFileSync(new URL("./components/pages/SearchPage.jsx", import.meta.url), "utf8");
  assert.match(search, /className="hs-search-playlist-meta"/);
  assert.match(sharedRows, /hs-search-page \.hs-search-playlist-result-row \.hs-search-track__duration[\s\S]*?display:\s*inline-flex !important/);
  assert.match(sharedRows, /hs-search-page \.hs-search-playlist-meta[\s\S]*?flex-direction:\s*row !important/);
});


test("Search playlist rows show the playing bars from hydrated playlist tracks and align duration with track rows", () => {
  const search = readFileSync(new URL("./components/pages/SearchPage.jsx", import.meta.url), "utf8");
  assert.match(search, /playlistDetailsRevision/);
  assert.match(search, /String\(player\.getState\(\)\?\.sourcePlaylistId \?\? ""\) === String\(playlist\.id\)/);
  assert.match(search, /playlistIsPlaying \? <span className="hs-search-playlist-playing-indicator"[^>]*><PlayingIndicator \/><\/span>/);
  assert.match(sharedRows, /hs-library-page \.hs-library-playlist-row \.hs-library-playlist-playing-indicator[\s\S]*?translateX\(24px\)/);
  assert.match(sharedRows, /hs-search-playlist-playing-indicator[\s\S]*?translateX\(12px\)/);
  assert.match(sharedRows, /hs-search-playlist-result-row > \.hs-search-track__duration[\s\S]*?translateX\(-12px\)/);
});
