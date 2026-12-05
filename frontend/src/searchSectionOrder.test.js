import assert from "node:assert/strict";
import {
  readFileSync,
} from "node:fs";
import test from "node:test";


const searchPageSource =
  readFileSync(
    new URL(
      "./components/pages/SearchPage.jsx",
      import.meta.url,
    ),
    "utf8",
  );

const searchStylesSource = readFileSync(
  new URL("./styles/search.css", import.meta.url),
  "utf8",
);

const messagesPageSource = readFileSync(
  new URL("./components/pages/MessagesPage.jsx", import.meta.url),
  "utf8",
);

const artistProfilePageSource = readFileSync(
  new URL("./components/pages/ArtistProfilePage.jsx", import.meta.url),
  "utf8",
);

const artistApiSource = readFileSync(
  new URL("./artistApi.js", import.meta.url),
  "utf8",
);

const appSource = readFileSync(
  new URL("./App.jsx", import.meta.url),
  "utf8",
);



test(
  "search result sections preserve the current discovery layout",
  () => {
    const playlistIndex =
      searchPageSource.indexOf(
        "{showPlaylists &&",
      );

    const discoveryIndex =
      searchPageSource.indexOf(
        'className="hs-search-discovery-shell"',
      );

    const discoveryGridIndex =
      searchPageSource.indexOf(
        'className="hs-search-discovery-grid"',
        discoveryIndex,
      );

    const albumIndex =
      searchPageSource.indexOf(
        "{albumPanel}",
        discoveryGridIndex,
      );

    const artistIndex =
      searchPageSource.indexOf(
        "{artistPanel}",
        discoveryGridIndex,
      );

    const collaborationIndex =
      searchPageSource.indexOf(
        "{collaborationPanel}",
        discoveryGridIndex,
      );

    const peopleIndex =
      searchPageSource.indexOf(
        "{showPeople &&",
      );

    const tracksIndex =
      searchPageSource.indexOf(
        "{showTracks &&",
      );


    assert.ok(
      playlistIndex >= 0,
      "Playlist section was not found.",
    );

    assert.ok(
      discoveryIndex >= 0,
      "Discovery section was not found.",
    );

    assert.ok(
      albumIndex >= 0,
      "Album panel was not found.",
    );

    assert.ok(
      artistIndex >= 0,
      "Artist panel was not found.",
    );

    assert.ok(
      collaborationIndex >= 0,
      "Collaboration panel was not found.",
    );

    assert.ok(
      peopleIndex >= 0,
      "People section was not found.",
    );

    assert.ok(
      tracksIndex >= 0,
      "Tracks section was not found.",
    );


    assert.ok(
      playlistIndex <
        discoveryIndex,
      "Playlists must stay above the discovery deck.",
    );

    assert.ok(
      albumIndex <
        artistIndex,
      "Albums must appear before Artists.",
    );

    assert.ok(
      artistIndex <
        collaborationIndex,
      "Artists must appear before Collaborations.",
    );

    assert.ok(
      tracksIndex <
        discoveryIndex,
      "Tracks must stay above the discovery deck.",
    );

    assert.ok(
      discoveryIndex <
        peopleIndex,
      "Discovery sections must appear before People.",
    );
  },
);

test(
  "search completion state is defined and empty-state only follows the current completed query",
  () => {
    assert.match(searchPageSource, /const \[completedSearchQuery, setCompletedSearchQuery\] = useState/);
    assert.match(searchPageSource, /completedSearchQuery === normalizedQuery/);
    assert.match(searchPageSource, /setCompletedSearchQuery\(normalizedQuery\)/);
    const playlistSearchStart = searchPageSource.indexOf("async function searchAllMatchingPlaylists");
    const playlistSearchEnd = searchPageSource.indexOf("function mergeMatchingPlaylistResults", playlistSearchStart);
    const playlistSearchSource = searchPageSource.slice(playlistSearchStart, playlistSearchEnd);
    assert.match(playlistSearchSource, /completed = false/);
    assert.match(playlistSearchSource, /if \(completed && !signal\?\.aborted && !controller\.signal\.aborted\)/);
    assert.doesNotMatch(playlistSearchSource, /setTimeout/);
  },
);


test("search shortcut polish and instant social cache are present", () => {
  assert.match(searchPageSource, /is-newly-released/);
  assert.match(searchStylesSource, /hs-search-discovery__tile\.is-newly-released::before/);
  assert.match(searchStylesSource, /min-height: 82px/);
  assert.match(searchStylesSource, /hs-library-console \.hs-search-primary-action/);
  assert.match(searchStylesSource, /hs-library-console \.hs-search-filterbar/);
  assert.doesNotMatch(messagesPageSource, /hs-messages-unread/);
});


test("Library text suggestions replace search history and discovery shortcuts remain lightweight", () => {
  assert.match(searchPageSource, /getCachedLibraryAsync\s*\(\s*offlineOwnerKey\s*\)/);
  assert.match(searchPageSource, /librarySuggestionItems/);
  assert.match(searchPageSource, /aria-label="Library suggestions"/);
  assert.match(searchPageSource, /hs-search-library-suggestion/);
  assert.match(searchPageSource, /setSuggestionsDismissed\s*\(\s*true\s*\)/);
  assert.match(searchPageSource, /setSuggestionsDismissed\s*\(\s*false\s*\)/);
  assert.doesNotMatch(searchPageSource, /readRecentSearches|saveRecentSearch|removeRecentSearch|Recent search suggestions/);
  const discoveryTiles = searchPageSource.slice(
    searchPageSource.indexOf('className="hs-search-discovery__tiles"'),
    searchPageSource.indexOf("!openedPlaylist && normalizedQuery && completedSearchQuery"),
  );
  assert.doesNotMatch(discoveryTiles, /PlaylistArtwork|artworkUrls/);
  assert.match(discoveryTiles, /hs-search-discovery__tile-art/);
  assert.match(discoveryTiles, /discoveryPeopleArtwork\.map/);
  assert.match(discoveryTiles, /hs-search-discovery__tile-sparkles/);
  assert.match(searchStylesSource, /hs-search-history-suggestions/);
  assert.match(searchStylesSource, /hs-search-discovery__tile-sparkles/);
  assert.match(searchStylesSource, /hs-search-history-suggestion__open/);
  assert.match(searchStylesSource, /hs-search-discovery__tile-art-cover--1/);
});

test("home quick picks have right-side sparkle accents and Library playlist action is right-aligned", () => {
  const homeFeedSource = readFileSync(
    new URL("./components/home/HomeFeedSections.jsx", import.meta.url),
    "utf8",
  );
  const homeFeedStylesSource = readFileSync(
    new URL("./styles/homeFeed.css", import.meta.url),
    "utf8",
  );
  const surfaceStylesSource = readFileSync(
    new URL("./styles/surfaceConsistency.css", import.meta.url),
    "utf8",
  );
  assert.match(homeFeedSource, /home-track-tile__sparkles/);
  assert.match(homeFeedStylesSource, /home-quick-picks .*home-track-tile__sparkles/);
  assert.match(homeFeedStylesSource, /:focus-visible .*home-track-tile__sparkles/);
  assert.match(surfaceStylesSource, /hs-library-console .*search-console__heading.*display: flex/);
  assert.match(surfaceStylesSource, /hs-library-console .*search-primary-action.*margin-left: auto/);
});

test("artist profiles cache instantly and reuse album covers without portrait polling", () => {
  assert.match(artistProfilePageSource, /getCachedArtistProfile\(artistName, artistCacheOwner\)/);
  assert.match(artistProfilePageSource, /getArtistProfile\(artistName, artistCacheOwner\)/);
  assert.match(artistProfilePageSource, /profile\?\.albums\?\.find/);
  assert.match(artistApiSource, /artistProfileCache = new Map/);
  assert.match(artistApiSource, /PERSISTED_RECENT_ARTISTS_LIMIT/);
  assert.match(artistApiSource, /ARTIST_PROFILE_REFRESH_INTERVAL_MS/);
  assert.match(artistApiSource, /artistProfileFetchedAt/);
  assert.doesNotMatch(artistProfilePageSource, /getArtistArtworkStatus|artwork_status|has_profile_picture/);
  assert.doesNotMatch(artistApiSource, /getArtistArtworkStatus|artistPortrait/);
  assert.match(searchStylesSource, /hs-artist-hero__art\s*\{[^}]*width:\s*164px/s);
});


test("collaboration search rows use collaborative songs and preserve queue track identity", () => {
  const collaborationMap = searchPageSource.slice(
    searchPageSource.indexOf("collaborationTracks.map"),
    searchPageSource.indexOf("const albumPanel"),
  );
  assert.match(searchPageSource, /const collaborationTracks = sortResultItems\(displayResults\.tracks\.filter\(isCollaborativeTrack\), sortModes\.collaborations/);
  assert.match(searchPageSource, /getTriggerProps\("collaborations"\)/);
  assert.match(searchPageSource, /getSortButtonProps\("collaborations"\)/);
  assert.match(collaborationMap, /onClick=\{\(\) => playTrack\(collaborationIndex, collaborationTracks\)\}/);
  assert.match(searchPageSource, /const selected = localTracks\[trackIndex\]/);
  assert.match(searchPageSource, /localTracks\.findIndex\([\s\S]*?String\(\s*track\.id,?\s*\)[\s\S]*?String\(\s*selected\.id,?\s*\)/);
  assert.match(searchPageSource, /playTrackQueue\(\s*queue,\s*localIndex,\s*\)/);
  assert.match(collaborationMap, /track\.title/);
  assert.match(collaborationMap, /ArtistCreditLinks/);
});


test("100-song listening milestone uses playback progress and enters the bell notification center", () => {
  assert.match(appSource, /hypersynced\.stream-milestones\.v1/);
  assert.match(appSource, /currentTime < threshold/);
  assert.match(appSource, /snapshot\.count % 100 === 0/);
  assert.match(appSource, /setMilestoneNotification\(/);
  assert.match(appSource, /milestoneNotification=\{milestoneNotification\}/);
  const notificationPanel = readFileSync(new URL("./components/ui/MessageNotificationPanel.jsx", import.meta.url), "utf8");
  assert.match(notificationPanel, /milestoneNotification\.title/);
});

test("Quick Picks mobile hides its persistent circular play overlay", () => {
  const homeFeedStylesSource = readFileSync(
    new URL("./styles/homeFeed.css", import.meta.url),
    "utf8",
  );
  assert.match(homeFeedStylesSource, /@media\s*\(max-width:\s*767px\)[\s\S]*?\.home-quick-picks\s+\.home-track-tile__play[\s\S]*?display:\s*none/);
});


test("artist profile album cover is sized for mobile and fills the hero art area", () => {
  assert.match(searchStylesSource, /hs-artist-hero__art\s*\{[^}]*width:\s*164px/s);
  assert.match(searchStylesSource, /hs-artist-hero__art img\s*\{[^}]*object-fit:\s*cover/s);
});
