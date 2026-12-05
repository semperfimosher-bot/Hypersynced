import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("global app header search is restored and Search page remains wired", () => {
  const app = read("./App.jsx");
  const topbar = read("./components/layout/DesktopTopbar.jsx");
  const desktopStyles = read("./styles/desktop.css");

  assert.match(topbar, /type=["']search["']/);
  assert.match(topbar, /placeholder="Search songs, artists, genres, or type a vibe\.\.\."/);
  assert.match(desktopStyles, /minmax\(120px, 0\.55fr\)[\s\S]*minmax\(300px, 560px\)[\s\S]*minmax\(120px, 0\.45fr\)/);
  assert.match(app, /searchQuery=\{searchQuery\}/);
  assert.match(app, /updateTopbarSearch|openSearchFromTopbar/);
  assert.match(app, /<SearchPage/);
  assert.match(app, /onQueryChange=\{onQueryChange\}/);
});

test("playlist artwork defers non-visible tiles while keeping a small warm-cache batch", () => {
  const artwork = read("./components/ui/PlaylistArtwork.jsx");
  const warmCache = read("./artworkWarmCache.js");

  assert.match(artwork, /loading = ["']lazy["']/);
  assert.match(artwork, /fetchPriority = ["']auto["']/);
  assert.match(warmCache, /warmArtworkUrls\(urls, limit, true\)/);
});


test("Home cards stay eager while Search track artwork is lazy", () => {
  const homeCards = read("./components/home/HomeFeedSections.jsx");
  const searchArtwork = read("./components/search/SearchArtworkImage.jsx");
  const warmCache = read("./artworkWarmCache.js");
  const searchPage = read("./components/pages/SearchPage.jsx");

  assert.match(warmCache, /dns-prefetch/);
  assert.match(warmCache, /preconnect/);
  assert.equal(warmCache.includes("new Image("), false);
  assert.match(searchArtwork, /import\("\.\.\/\.\.\/searchArtworkCache\.js"\)/);
  assert.match(searchArtwork, /getSearchArtwork\(src\)/);
  assert.doesNotMatch(searchArtwork, /useSharedArtworkImage|useState|useEffect/);
  const trackArtwork = read("./components/ui/TrackArtwork.jsx");
  assert.doesNotMatch(trackArtwork, /refreshSearchArtwork/);
  assert.match(trackArtwork, /const imageSrc = artworkUrl/);
  assert.doesNotMatch(trackArtwork, /useSharedArtworkImage|shared\.direct/);

  assert.match(homeCards, /loading="eager" decoding="async" fetchPriority="high"/);
  assert.match(searchArtwork, /loading = ["']lazy["']/);
  assert.match(searchArtwork, /fetchPriority = ["']auto["']/);
  assert.equal(searchPage.includes('loading="lazy"'), true);
  assert.equal(searchPage.includes('fetchPriority="auto"'), true);
});

test("playlist rows keep duration and downloaded check while hiding duplicate owner and track-count metadata", () => {
  const searchPage = read("./components/pages/SearchPage.jsx");
  const libraryPage = read("./components/pages/LibraryPage.jsx");

  assert.doesNotMatch(searchPage, /hs-playlist-track-count">\{playlist\.track_count\}/);
  assert.doesNotMatch(libraryPage, /hs-playlist-track-count">\{playlist\.track_count\}/);
  assert.match(searchPage, /playlist\.track_count/);
  assert.doesNotMatch(libraryPage, /hs-search-track__copy-meta/);
  assert.match(libraryPage, /hs-search-track__duration/);
  assert.match(libraryPage, /hs-download-inline-check/);
});

test("Library playlist rows render one downloaded check and Search playlist rows hydrate their duration", () => {
  const searchPage = read("./components/pages/SearchPage.jsx");
  const libraryPage = read("./components/pages/LibraryPage.jsx");

  assert.match(libraryPage, /playlist\.is_offline_download \|\| rowDownload\?\.status === "downloaded" \? <span className="hs-download-inline-check/);
  assert.match(libraryPage, /playlist\.is_offline_download \|\| rowDownload\?\.status === "downloaded"\s*\? null/);
  assert.match(searchPage, /setPlaylistDurationById/);
  assert.match(searchPage, /getPlaylist\(playlist\.id, \{ limit: 100, offset: 0 \}\)/);
  assert.match(searchPage, /playlistDurationById\[String\(playlist\.id\)\]/);
});

test("Search Albums filter is slightly narrower", () => {
  const searchStyles = read("./styles/search.css");

  assert.match(searchStyles, /width: 104px !important;\s*min-width: 104px !important;/);
});

test("volume dial uses a visible tapered black pointer and Albums filter stays compact", () => {
  const player = read("./components/player/PlayerBar.jsx");
  const styles = read("./styles/search.css");
  assert.match(player, /volumeNeedlePath/);
  assert.match(player, /<path d=\{volumeNeedlePath\} fill="#05090c"/);
  assert.match(styles, /flex: 0 0 96px !important;/);
  assert.match(styles, /width: 96px !important;/);
  assert.match(styles, /max-width: 96px !important;/);
  assert.match(styles, /left: 50% !important;/);
  assert.equal(styles.includes("transform: translateX(-50%) !important;"), true);
});


test("audio element does not force cross-origin CORS for direct B2 playback", () => {
  const audioPlayer = read("./audioPlayer.js");
  assert.doesNotMatch(audioPlayer, /audio\.crossOrigin\s*=/);
  assert.match(audioPlayer, /audio\.preload\s*=\s*"auto"/);
});

test("playlist play starts at the first currently sorted track and Search suggestions come only from the Library", () => {
  const libraryPage = read("./components/pages/LibraryPage.jsx");
  const searchPage = read("./components/pages/SearchPage.jsx");
  assert.match(libraryPage, /playLibraryTrackCollection\(genreFilteredSelectedPlaylistTracks, 0\)/);
  assert.match(libraryPage, /sortResultItems\([\s\S]*fullPlaylist\.tracks \?\? \[\],[\s\S]*sortModes\.selectedPlaylistTracks/);
  assert.match(searchPage, /getCachedLibraryAsync\(offlineOwnerKey\)/);
  assert.match(searchPage, /librarySuggestionItems/);
  assert.match(searchPage, /aria-label="Library suggestions"/);
  assert.doesNotMatch(searchPage, /readRecentSearches|saveRecentSearch|removeRecentSearch|Recent search suggestions/);
});
