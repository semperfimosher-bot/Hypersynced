import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import * as player from "./audioPlayer.js";
import { apiRequest } from "./api/client.js";
import { shouldSendVisitorHeartbeat } from "./visitorHeartbeat.js";
import { bindAccountPlayback } from "./accountPlayback.js";
import { recordDevicePlayback } from "./deviceListeningStats.js";

import {
  getGreetingName,
  isAdminUser
} from "./utils/user.js";

import {
  cacheUserProfile,
  hasStoredSession,
  logoutSession,
  readCachedUserProfile,
  restoreSession,
  saveAuthSession,
  shouldRestoreSession,
} from "./api/auth.js";


import {
  readCachedAppView,
  writeCachedAppView,
} from "./appViewCache.js";

import HexBackdrop from "./components/HexBackdrop.jsx";

import Icon from "./components/ui/Icon.jsx";

import {
  ADMIN_NAV_ITEMS,
  LIBRARY_TABS,
  NAV_ITEMS,
  PAGE_TITLES,
  SEARCH_CATEGORIES,
  SEARCH_SUGGESTIONS,
} from "./constants.js";

const NotificationDetailOverlay = lazy(() => import("./components/ui/NotificationDetailOverlay.jsx"));

import PageErrorBoundary from
  "./components/ui/PageErrorBoundary.jsx";

import PlayerBar from
  "./components/player/PlayerBar.jsx";

const MobilePlayerDetails = lazy(() => import("./components/player/MobilePlayerDetails.jsx"));

import BrandLogo from "./components/ui/BrandLogo.jsx";

import PasswordRecoveryOverlay, {
  readPasswordRecoveryLinkFromLocation,
  readPasswordResetTokenFromLocation,
} from "./components/auth/PasswordRecoveryOverlay.jsx";

import MobileHeader from "./components/layout/MobileHeader.jsx";

import MobileBottomNav from
  "./components/layout/MobileBottomNav.jsx";

const AuthOverlay = lazy(() => import("./components/auth/AuthOverlay.jsx"));

import DesktopSidebar from "./components/layout/DesktopSidebar.jsx";

import DesktopTopbar from "./components/layout/DesktopTopbar.jsx";

import DesktopRightRail from "./components/layout/DesktopRightRail.jsx";













import SectionHeading from "./components/ui/SectionHeading.jsx";





import {
  getOfflineOwnerKey,
  removeAllOfflineDownloadsForOwner,
} from "./offlineDownloads.js";

import {
  clearCachedLibraryScope,
} from "./libraryCache.js";

import {
  saveOfflineIdentity,
  clearOfflineIdentity,
} from "./mediaStore.js";



import {
  getPwaInstallState,
  requestPwaInstall,
  subscribePwaInstall,
} from "./pwaInstall.js";


import {
  MUSIC_SHARE_REQUEST_EVENT,
  normalizeSharedMusicItem,
} from "./musicShare.js";

import {
  sharedMusicSearchQuery,
} from "./sharedMusicNavigation.js";

import {
  notifyListeningHistoryChanged,
} from "./homeRecentlyPlayed.js";
import { clearProfileSnapshot, writeProfileSnapshot } from "./profileSnapshotCache.js";
import { getMyProfile } from "./profileApi.js";
import { clearMessagesListSnapshot, writeMessagesListSnapshot } from "./messagesListCache.js";
import { getConversations } from "./messageApi.js";

import useMessageNotifications from
  "./hooks/useMessageNotifications.js";

import useDownloadedPlaylistUpdates from
  "./hooks/useDownloadedPlaylistUpdates.js";

const AppInstallModal = lazy(() => import("./components/ui/AppInstallModal.jsx"));

const loadHomePage = () => import("./components/pages/HomePage.jsx");
const HomePage = lazy(loadHomePage);

function preloadPage(page) {
  let request;

  switch (page) {
    case "home":
      request = loadHomePage();
      break;
    case "library":
      request = import("./components/pages/LibraryPage.jsx");
      break;
    case "search":
      request = import("./components/pages/SearchPage.jsx");
      break;
    case "messages":
      request = import("./components/pages/MessagesPage.jsx");
      break;
    case "profile":
      request = import("./components/pages/ProfilePage.jsx");
      break;
    case "total-played":
      request = import("./components/pages/TotalPlayedPage.jsx");
      break;
    case "device-played":
      request = import("./components/pages/DevicePlayedPage.jsx");
      break;
    case "listening-time":
      request = import("./components/pages/ListeningTimePage.jsx");
      break;
    case "public-profile":
      request = import("./components/pages/PublicProfilePage.jsx");
      break;
    case "admin":
      request = import("./components/pages/AdminDashboardPage.jsx");
      break;
    case "admin-devices":
      request = import("./components/pages/AdminVisitorDevicesPage.jsx");
      break;
    case "admin-uploads":
      request = import("./components/pages/AdminUploadsPage.jsx");
      break;
    case "admin-catalog":
      request = import("./components/pages/AdminCatalogPage.jsx");
      break;
    default:
      return Promise.resolve();
  }

  // Hover/focus preloading is opportunistic. A failed speculative import
  // must not create an unhandled rejection or interfere with real navigation.
  return request.catch(() => undefined);
}
// Start fetching the default page during app bootstrap while keeping its code
// out of the main bundle's parse/evaluation path.
void loadHomePage().catch(() => {});
const LibraryPage = lazy(() => import("./components/pages/LibraryPage.jsx"));
const SearchPage = lazy(() => import("./components/pages/SearchPage.jsx"));
const MessagesPage = lazy(() => import("./components/pages/MessagesPage.jsx"));
const ProfilePage = lazy(() => import("./components/pages/ProfilePage.jsx"));
const TotalPlayedPage = lazy(() => import("./components/pages/TotalPlayedPage.jsx"));
const DevicePlayedPage = lazy(() => import("./components/pages/DevicePlayedPage.jsx"));
const ListeningTimePage = lazy(() => import("./components/pages/ListeningTimePage.jsx"));
const PublicProfilePage = lazy(() => import("./components/pages/PublicProfilePage.jsx"));
const AdminUploadsPage = lazy(() => import("./components/pages/AdminUploadsPage.jsx"));
const AdminCatalogPage = lazy(() => import("./components/pages/AdminCatalogPage.jsx"));
const AdminDashboardPage = lazy(() => import("./components/pages/AdminDashboardPage.jsx"));
const AdminVisitorDevicesPage = lazy(() => import("./components/pages/AdminVisitorDevicesPage.jsx"));
// -----------------------------------------------------------------------------
// Pages
// -----------------------------------------------------------------------------
// -----------------------------------------------------------------------------
// Routing
// -----------------------------------------------------------------------------

function MainPage({
  activePage,
  currentUser,
  profileUsername,
  playlistToOpen,
  onOpenPlaylist,
  onPlaylistOpened,
  artistToOpen,
  onArtistOpened,
  onOpenArtist,
  onOpenProfile,
  onMessageUser,
  messageUsername,
  onMessageUsernameHandled,
  sharedMusicToSend,
  onSharedMusicHandled,
  onOpenSharedMusic,
  onMessageNotificationsChanged,
  onProfileUpdated,
  onNavigate,
  onOpenAuth,
  onLogout,
  query,
  onQueryChange,
  compactMode,
  onToggleCompact,
  statusMessage,
  onStatusMessage,
  searchResetToken,
  libraryResetToken,
  messagesResetToken,
  activePlaylistDownloads,
  installState,
  onInstallApp,
}) {
  const [totalPlayedVisited, setTotalPlayedVisited] = useState(activePage === "total-played");
  const [searchVisited, setSearchVisited] = useState(activePage === "search");
  useEffect(() => {
    if (activePage === "total-played") setTotalPlayedVisited(true);
  }, [activePage]);
  useEffect(() => {
    if (activePage === "search") setSearchVisited(true);
  }, [activePage]);

  function renderPage(
    page,
    cachedProfileUsername,
  ) {
    const adminPage =
      page === "admin-devices" ||
      ADMIN_NAV_ITEMS.some(
        (item) =>
          item.id === page,
      );

    if (adminPage) {
      if (
        !isAdminUser(
          currentUser,
        )
      ) {
        return (
          <div className="page-stack">
            <section className="admin-page__denied">
              <Icon
                name="lock"
                size={28}
              />

              <h2>
                Admin access required
              </h2>

              <p>
                This area is available
                only to HyperSynced
                administrators.
              </p>
            </section>
          </div>
        );
      }

      if (
        page === "admin"
      ) {
        return (
          <AdminDashboardPage
            onNavigate={
              onNavigate
            }
          />
        );
      }

      if (page === "admin-devices") {
        return <AdminVisitorDevicesPage />;
      }

      if (
        page ===
        "admin-uploads"
      ) {
        return (
          <AdminUploadsPage />
        );
      }

      if (
        page ===
        "admin-catalog"
      ) {
        return (
          <AdminCatalogPage />
        );
      }
    }


    if (page === "search") return null;


    if (
      page === "messages"
    ) {
      if (
        currentUser?.account_type !==
          "registered"
      ) {
        return (
          <div className="page-stack">
            <section className="admin-page__denied">
              <Icon
                name="mail"
                size={28}
              />

              <h2>
                Sign in to message
              </h2>

              <p>
                Private messages are available
                to registered HyperSynced accounts.
              </p>

              <button
                type="button"
                className="hs-search-primary-action"
                onClick={
                  onOpenAuth
                }
              >
                Sign in
              </button>
            </section>
          </div>
        );
      }

      return (
        <MessagesPage
          currentUser={
            currentUser
          }
          initialUsername={
            messageUsername
          }
          onInitialUsernameHandled={
            onMessageUsernameHandled
          }
          sharedMusicToSend={
            sharedMusicToSend
          }
          onSharedMusicHandled={
            onSharedMusicHandled
          }
          onOpenSharedMusic={
            onOpenSharedMusic
          }
          onUnreadChange={
            onMessageNotificationsChanged
          }
          onOpenProfile={
            onOpenProfile
          }
          resetToken={
            messagesResetToken
          }
        />
      );
    }


    if (
      page === "library"
    ) {
      return (
        <LibraryPage
          currentUser={
            currentUser
          }
          resetToken={
            libraryResetToken
          }
          onOpenAuth={
            onOpenAuth
          }
          initialPlaylistId={
            playlistToOpen
          }
          onInitialPlaylistHandled={
            onPlaylistOpened
          }
          activePlaylistDownloads={
            activePlaylistDownloads
          }
        />
      );
    }


    if (page === "total-played") {
      return null;
    }

    if (page === "device-played") {
      return <DevicePlayedPage currentUser={currentUser} />;
   }

    if (page === "listening-time") {
      return <ListeningTimePage currentUser={currentUser} />;
    }

    if (
      page === "profile"
    ) {
      return (
        <ProfilePage
          currentUser={
            currentUser
          }
          onOpenAuth={
            onOpenAuth
          }
          onLogout={
            onLogout
          }
          compactMode={
            compactMode
          }
          onToggleCompact={
            onToggleCompact
          }
          statusMessage={
            statusMessage
          }
          onStatusMessage={
            onStatusMessage
          }
          onOpenProfile={
            onOpenProfile
          }
          onSearchArtist={
            onOpenArtist
          }
          onProfileUpdated={
            onProfileUpdated
          }
          onNavigate={
            onNavigate
          }
          installState={
            installState
          }
          onInstallApp={
            onInstallApp
          }

        />
      );
    }


    if (
      page ===
        "public-profile" &&
      cachedProfileUsername
    ) {
      return (
        <PublicProfilePage
          username={
            cachedProfileUsername
          }
          currentUser={
            currentUser
          }
          onOpenAuth={
            onOpenAuth
          }
          onOpenProfile={
            onOpenProfile
          }
          onSearchArtist={
            onOpenArtist
          }
        />
      );
    }


    return (
      <HomePage
        currentUser={
          currentUser
        }
        onNavigate={
          onNavigate
        }
        onOpenAuth={
          onOpenAuth
        }
        onOpenArtist={
          onOpenArtist
        }
      />
    );
  }


  return (
    <PageErrorBoundary key="main-pages" scope={activePage}>
      <Suspense
        fallback={
          <div
            className="hs-profile-page page-stack"
            role="status"
            aria-live="polite"
            aria-busy="true"
          >
            <div className="hs-profile-skeleton" />
            <div className="hs-profile-skeleton" />
            <div className="hs-profile-skeleton" />
          </div>
        }
      >
        {renderPage(activePage, profileUsername)}
        {searchVisited ? (
          <div className={"hs-search-keepalive" + (activePage === "search" ? " is-active" : "")} aria-hidden={activePage !== "search"}>
            <SearchPage
              currentUser={currentUser}
              query={query}
              resetToken={searchResetToken}
              initialArtistName={artistToOpen}
              onInitialArtistHandled={onArtistOpened}
              onQueryChange={onQueryChange}
              onOpenProfile={onOpenProfile}
              onMessageUser={onMessageUser}
              onOpenPlaylist={onOpenPlaylist}
              onOpenAuth={onOpenAuth}
              activePlaylistDownloads={activePlaylistDownloads}
              isActive={activePage === "search"}
            />
          </div>
        ) : null}
        {totalPlayedVisited ? (
          <div className={`hs-total-played-keepalive${activePage === "total-played" ? " is-active" : ""}`} aria-hidden={activePage !== "total-played"}>
            <TotalPlayedPage currentUser={currentUser} isActive={activePage === "total-played"} />
          </div>
        ) : null}
      </Suspense>
    </PageErrorBoundary>
  );
}


// ======================================================================================
// App shell
// ======================================================================================

function isAutomatedStatusMessage(message) {
  return /heartbeat|automated|automation|monitor(?:ing)?|health check|service status|scheduled|background (?:job|task)|worker status|system check|polling/i.test(String(message ?? ""));
}

function shouldKeepTextFocus(
  target,
) {
  if (
    !(target instanceof Element)
  ) {
    return false;
  }

  return Boolean(
    target.closest(
      [
        "textarea",
        "select",
        "[contenteditable='true']",
        "[role='textbox']",
        "input:not([type='button']):not([type='submit']):not([type='reset']):not([type='checkbox']):not([type='radio']):not([type='range']):not([type='file'])",
      ].join(", "),
    ),
  );
}


function shouldIgnorePlaybackShortcut(
  target,
) {
  if (
    !(target instanceof Element)
  ) {
    return false;
  }

  return Boolean(
    target.closest(
      [
        "input",
        "textarea",
        "select",
        "button",
        "a[href]",
        "[contenteditable='true']",
        "[role='button']",
        "[role='textbox']",
        "[role='slider']",
        "[role='menuitem']",
      ].join(", "),
    ),
  );
}


export default function App() {
  const entryParams = new URLSearchParams(window.location.search);
  const entryAuthMode = ["signin", "create"].includes(entryParams.get("auth"))
    ? entryParams.get("auth")
    : "";
  const guestEntry = entryParams.get("guest") === "1";
  const [installRequested] = useState(() => entryParams.get("install") === "1");
  const installRequestHandledRef = useRef(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    let changed = false;
    for (const key of ["auth", "guest", "install", "entry"]) {
      if (params.has(key)) {
        params.delete(key);
        changed = true;
      }
    }
    if (changed) {
      const query = params.toString();
      window.history.replaceState(
        window.history.state,
        "",
        window.location.pathname + (query ? `?${query}` : "") + window.location.hash,
      );
    }
  }, []);

  useEffect(() => {
    let visitorToken = "";
    try {
      visitorToken = window.localStorage.getItem("hs-visitor-token") || "";
      if (!visitorToken || visitorToken.length < 32) {
        visitorToken = window.crypto.randomUUID().replaceAll("-", "") + window.crypto.randomUUID().replaceAll("-", "");
        window.localStorage.setItem("hs-visitor-token", visitorToken);
      }
    } catch {
      return undefined;
    }
    let lastHeartbeatAttempt = 0;
    const heartbeatStorageKey = "hs-visitor-heartbeat-last-at";
    const sendHeartbeat = () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      let sharedLastAttempt = lastHeartbeatAttempt;
      try {
        const storedLastAttempt = Number(
          window.localStorage.getItem(heartbeatStorageKey),
        );
        if (Number.isFinite(storedLastAttempt) && storedLastAttempt > sharedLastAttempt) {
          sharedLastAttempt = storedLastAttempt;
        }
      } catch {
        // Keep the in-memory throttle when storage is unavailable.
      }
      if (!shouldSendVisitorHeartbeat(sharedLastAttempt, now)) return;
      lastHeartbeatAttempt = now;
      try {
        window.localStorage.setItem(heartbeatStorageKey, String(now));
      } catch {
        // Storage is optional; the heartbeat remains throttled in this tab.
      }
      void apiRequest("/visitors/heartbeat", {
        method: "POST",
        headers: { "X-HS-Visitor-Id": visitorToken },
      }).then((result) => {
        if (result?.revoked) window.dispatchEvent(new Event("hypersync:session-revoked"));
      }).catch(() => {});
    };
    sendHeartbeat();
    const timer = window.setInterval(sendHeartbeat, 300_000);
    const onVisibility = () => sendHeartbeat();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);
  // Resolve the account-scoped saved page synchronously before the first render.
  // This prevents Home from flashing while session restoration runs.
  const [startupAppView] = useState(() => {
    const cachedUser = entryAuthMode || guestEntry
      ? null
      : readCachedUserProfile();
    return cachedUser
      ? readCachedAppView(cachedUser.id, cachedUser.role)
      : null;
  });

  // Render the last saved account immediately. Cached profile is display context
  // only; protected requests still require server session validation.
  const [currentUser, setCurrentUser] =
    useState(() => (
      entryAuthMode || guestEntry
        ? null
        : readCachedUserProfile()
    ));
  useEffect(() => {
    const owner = currentUser?.id ?? currentUser?.username ?? null;
    if (!owner) return undefined;
    let previous = player.getState();
    return player.subscribe((nextState) => {
      recordDevicePlayback(owner, nextState, previous);
      previous = nextState;
    });
  }, [currentUser?.id, currentUser?.username]);


  // Playback and navigation are restored from this browser's local snapshots.
  const [accountStateReady, setAccountStateReady] =
    useState(() => (
      Boolean(entryAuthMode || guestEntry) ||
      !shouldRestoreSession()
    ));

  const [activePage, setActivePage] =
    useState(() => startupAppView?.activePage ?? "home");
  const totalPlayedScrollPositionRef = useRef(0);
  useEffect(() => {
    if (activePage !== "total-played") return undefined;
    const frame = window.requestAnimationFrame(() => {
      const main = document.querySelector(".main-content");
      if (main) main.scrollTop = totalPlayedScrollPositionRef.current;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activePage]);

  // Invalidates asynchronous saved-view/session restores after user navigation.
  const navigationGenerationRef = useRef(0);

    const [
    activeProfileUsername,
    setActiveProfileUsername,
  ] = useState(() => startupAppView?.profileUsername ?? "");

  const [searchQuery, setSearchQuery] =
    useState("");

  const [
  searchResetToken,
  setSearchResetToken,
] = useState(0);

  const [
  libraryResetToken,
  setLibraryResetToken,
] = useState(0);

  const [
  messagesResetToken,
  setMessagesResetToken,
] = useState(0);

  const [
  playlistToOpen,
  setPlaylistToOpen,
  ] = useState(null);

  const [
    artistToOpen,
    setArtistToOpen,
  ] = useState("");

  const [
    messageToOpen,
    setMessageToOpen,
  ] = useState("");

  const [
    sharedMusicToSend,
    setSharedMusicToSend,
  ] = useState(null);

  const [
    installState,
    setInstallState,
  ] = useState(
    () => getPwaInstallState(),
  );

  const [
    installHelpMode,
    setInstallHelpMode,
  ] = useState("");

  const [
    recoveryOpen,
    setRecoveryOpen,
  ] = useState(
    () => {
      const recoveryLink =
        readPasswordRecoveryLinkFromLocation();

      return Boolean(
        readPasswordResetTokenFromLocation() ||
        (
          recoveryLink.identifier &&
          recoveryLink.code
        ),
      );
    },
  );

  const [
    mobilePlayerDetailsOpen,
    setMobilePlayerDetailsOpen,
  ] = useState(false);
  const [
    mobilePlayerDetailsLoaded,
    setMobilePlayerDetailsLoaded,
  ] = useState(false);

  const [authOpen, setAuthOpen] =
    useState(
      () => {
        const recoveryLink =
          readPasswordRecoveryLinkFromLocation();

        if (entryAuthMode) return true;
        if (guestEntry) return false;
        return (
          !readPasswordResetTokenFromLocation() &&
          !(
            recoveryLink.identifier &&
            recoveryLink.code
          ) &&
          !shouldRestoreSession() &&
          !readCachedUserProfile()
        );
      },
    );

  const [authMode, setAuthMode] =
    useState(entryAuthMode || "signin");

  const [compactMode, setCompactMode] =
    useState(false);

  const [statusMessage, setStatusMessage] =
    useState("");

  // Status messages are rendered globally so milestones are visible on every page,
  // including Home and mobile, rather than being tied to a page that may not render.
  useEffect(() => {
    if (!statusMessage) return undefined;
    const timer = window.setTimeout(() => setStatusMessage(""), 7000);
    return () => window.clearTimeout(timer);
  }, [statusMessage]);

  // Count meaningful playback per play session, including repeat plays of the same track.
  useEffect(() => {
    const owner = currentUser?.id ?? currentUser?.username ?? "guest-device";
    if (currentUser?.offline_only) return undefined;
    const storageKey = `hypersynced.stream-milestones.v1:${encodeURIComponent(String(owner))}`;
    let activeTrackId = null;
    let countedThisSession = false;
    let previousTime = 0;
    let snapshot = { count: 0, milestone: 0 };
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "{}");
      snapshot.count = Math.max(0, Math.floor(Number(saved.count) || 0));
      snapshot.milestone = Math.max(0, Math.floor(Number(saved.milestone) || 0));
    } catch {}
    const unsubscribe = player.subscribe((state) => {
      if (state?.phase !== "playing" || !state.trackId) return;
      const trackKey = String(state.trackId);
      const currentTime = Math.max(0, Number(state.currentTime) || 0);
      if (trackKey !== activeTrackId) {
        activeTrackId = trackKey;
        countedThisSession = false;
        previousTime = 0;
      } else if (countedThisSession && previousTime > 8 && currentTime < 3) {
        // Count a genuine restart only after playback had moved beyond the opening seconds.
        countedThisSession = false;
      }
      const duration = Number(state.duration) || 0;
      const threshold = duration > 0 ? Math.min(30, duration * 0.5) : 30;
      previousTime = currentTime;
      if (currentTime < threshold || countedThisSession) return;
      countedThisSession = true;
      snapshot.count += 1;
      const milestone = snapshot.count - (snapshot.count % 100);
      try {
        localStorage.setItem(storageKey, JSON.stringify(snapshot));
      } catch {}
      if (milestone > 0 && snapshot.count % 100 === 0 && milestone > snapshot.milestone) {
        snapshot.milestone = milestone;
        try {
          localStorage.setItem(storageKey, JSON.stringify(snapshot));
        } catch {}
        setStatusMessage(`🎉 ${milestone} songs streamed! Thanks for supporting HyperSynced and being part of our music community! 💙🎶`);
      }
    });
    return unsubscribe;
  }, [currentUser?.id, currentUser?.username, currentUser?.offline_only]);

  useEffect(() => {
    const onStatus = (event) => {
      if (event?.detail) setStatusMessage(String(event.detail));
    };
    window.addEventListener("hypersynced:status-message", onStatus);
    return () => window.removeEventListener("hypersynced:status-message", onStatus);
  }, []);

  const {
    activePlaylistDownloads,
    activePlaylistUpdate,
    dismissPlaylistUpdate,
    downloadActivePlaylistUpdate,
    resetDownloadedPlaylistUpdates,
  } = useDownloadedPlaylistUpdates({
    currentUser,
    onStatusMessage:
      setStatusMessage,
  });

  const [
    mobileSeekFeedback,
    setMobileSeekFeedback,
  ] = useState(null);

  const mobileSeekFeedbackTimerRef =
    useRef(null);

  const mobileTapRef =
    useRef({
      time:
        0,
      side:
        "",
      x:
        0,
      y:
        0,
    });

  const mobilePointerStartRef =
    useRef(null);

  useEffect(() => {
    return subscribePwaInstall(
      (nextState) => {
        setInstallState(
          nextState,
        );
      },
    );
  }, []);

  // Refresh profile snapshot quietly after authenticated startup. Cached profile
  // data is presentation-only and never replaces session authorization.
  useEffect(() => {
    const owner = currentUser?.id;
    if (!owner || currentUser?.offline_only) return undefined;
    let cancelled = false;
    void getMyProfile().then((profile) => {
      if (!cancelled && currentUser?.id === owner) {
        writeProfileSnapshot(owner, profile);
      }
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [currentUser?.id, currentUser?.offline_only]);

  // Warm the private conversation directory in the background so the
  // Messages page can render its last snapshot before its first visible visit.
  useEffect(() => {
    const owner = currentUser?.id;
    if (!owner || currentUser?.account_type !== "registered") return undefined;
    let cancelled = false;
    void getConversations().then((snapshot) => {
      if (!cancelled && currentUser?.id === owner) {
        writeMessagesListSnapshot(owner, snapshot);
      }
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [currentUser?.id, currentUser?.account_type]);

  // Warm common page chunks after the initial shell paint. This makes the
  // first navigation to Library/Search/Profile/Messages largely cache-backed.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void Promise.all([
        preloadPage("library"),
        preloadPage("search"),
        preloadPage("profile"),
        preloadPage("messages"),
      ]);
    }, 200);
    return () => window.clearTimeout(timer);
  }, []);


  useEffect(() => {
    let releaseTimer =
      null;

    const releaseNonTextFocus =
      (event) => {
        if (
          shouldKeepTextFocus(
            event.target,
          )
        ) {
          return;
        }

        if (releaseTimer) {
          window.clearTimeout(
            releaseTimer,
          );
        }

        /*
         * Wait until the click has fully
         * dispatched, then release button/
         * link/card focus back to dead
         * document space. Text entry keeps
         * focus so typing still works.
         */
        releaseTimer =
          window.setTimeout(
            () => {
              releaseTimer =
                null;

              const active =
                document.activeElement;

              if (
                active instanceof
                  HTMLElement
                && active !==
                  document.body
                && active !==
                  document.documentElement
                && !shouldKeepTextFocus(
                  active,
                )
              ) {
                active.blur();
              }
            },
            0,
          );
      };

    window.addEventListener(
      "click",
      releaseNonTextFocus,
    );

    window.addEventListener(
      "contextmenu",
      releaseNonTextFocus,
    );

    return () => {
      if (releaseTimer) {
        window.clearTimeout(
          releaseTimer,
        );
      }

      window.removeEventListener(
        "click",
        releaseNonTextFocus,
      );

      window.removeEventListener(
        "contextmenu",
        releaseNonTextFocus,
      );
    };
  }, []);


  useEffect(() => {
    const handlePlaybackShortcut =
      (event) => {
        const isSpace =
          event.code ===
            "Space" ||
          event.key ===
            " ";

        if (
          !isSpace ||
          event.repeat ||
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          event.defaultPrevented
        ) {
          return;
        }

        /*
         * Space is a HyperSync playback
         * shortcut only while this browser
         * tab is actually open and focused.
         * It must never behave like a
         * system-wide media hotkey.
         */
        if (
          document.visibilityState !==
            "visible" ||
          typeof document.hasFocus ===
            "function" &&
          !document.hasFocus()
        ) {
          return;
        }

        if (
          typeof window.matchMedia ===
            "function" &&
          !window.matchMedia(
            "(pointer: fine)",
          ).matches
        ) {
          return;
        }

        if (
          shouldIgnorePlaybackShortcut(
            event.target,
          )
        ) {
          return;
        }

        const playerState =
          player.getState();

        if (
          !playerState?.trackId
        ) {
          return;
        }

        event.preventDefault();

        void player
          .togglePlay()
          .catch(
            () => {},
          );
      };

    window.addEventListener(
      "keydown",
      handlePlaybackShortcut,
    );

    return () => {
      window.removeEventListener(
        "keydown",
        handlePlaybackShortcut,
      );
    };
  }, []);


  useEffect(() => {
    const isMobileGesture =
      () => (
        typeof window.matchMedia ===
          "function" &&
        window.matchMedia(
          "(max-width: 979px) and (pointer: coarse)",
        ).matches
      );

    const handlePointerDown =
      (event) => {
        if (
          event.pointerType !==
            "touch" ||
          !isMobileGesture()
        ) {
          return;
        }

        mobilePointerStartRef.current = {
          x:
            event.clientX,
          y:
            event.clientY,
        };
      };

    const handlePointerUp =
      (event) => {
        if (
          event.pointerType !==
            "touch" ||
          !isMobileGesture() ||
          shouldIgnorePlaybackShortcut(
            event.target,
          )
        ) {
          mobilePointerStartRef.current =
            null;

          return;
        }

        const start =
          mobilePointerStartRef.current;

        mobilePointerStartRef.current =
          null;

        if (
          start &&
          (
            Math.abs(
              event.clientX -
                start.x,
            ) >
              24 ||
            Math.abs(
              event.clientY -
                start.y,
            ) >
              24
          )
        ) {
          return;
        }

        const playerState =
          player.getState();

        if (
          !playerState?.trackId &&
          !playerState?.src
        ) {
          return;
        }

        const side =
          event.clientX <
          window.innerWidth / 2
            ? "back"
            : "forward";

        const now =
          Date.now();

        const previous =
          mobileTapRef.current;

        const isDoubleTap =
          previous.side ===
            side &&
          now -
            previous.time <=
            325 &&
          Math.abs(
            event.clientX -
              previous.x,
          ) <=
            90 &&
          Math.abs(
            event.clientY -
              previous.y,
          ) <=
            90;

        mobileTapRef.current = {
          time:
            now,
          side,
          x:
            event.clientX,
          y:
            event.clientY,
        };

        if (!isDoubleTap) {
          return;
        }

        event.preventDefault();

        mobileTapRef.current = {
          time:
            0,
          side:
            "",
          x:
            0,
          y:
            0,
        };

        const currentTime = Number.isFinite(playerState.currentTime)
          ? playerState.currentTime : 0;
        const duration = Number.isFinite(playerState.duration) && playerState.duration > 0
          ? playerState.duration : Infinity;

        const delta =
          side ===
            "back"
            ? -10
            : 10;

        const nextTime =
          Math.max(
            0,
            Math.min(
              currentTime +
                delta,
              duration,
            ),
          );

        player.seekTo(
          nextTime,
        );

        setMobileSeekFeedback({
          side,
          label:
            side === "back"
              ? "-10"
              : "+10",
        });

        if (
          mobileSeekFeedbackTimerRef
            .current
        ) {
          window.clearTimeout(
            mobileSeekFeedbackTimerRef
              .current,
          );
        }

        mobileSeekFeedbackTimerRef.current =
          window.setTimeout(
            () => {
              setMobileSeekFeedback(
                null,
              );

              mobileSeekFeedbackTimerRef.current =
                null;
            },
            650,
          );
      };

    window.addEventListener(
      "pointerdown",
      handlePointerDown,
      {
        passive:
          true,
      },
    );

    window.addEventListener(
      "pointerup",
      handlePointerUp,
      {
        passive:
          false,
      },
    );

    return () => {
      window.removeEventListener(
        "pointerdown",
        handlePointerDown,
      );

      window.removeEventListener(
        "pointerup",
        handlePointerUp,
      );

      if (
        mobileSeekFeedbackTimerRef
          .current
      ) {
        window.clearTimeout(
          mobileSeekFeedbackTimerRef
            .current,
        );

        mobileSeekFeedbackTimerRef.current =
          null;
      }
    };
  }, []);


  const searchStateTimerRef =
    useRef(null);

  const cancelPendingSearchSave =
  useCallback(() => {
    if (
      searchStateTimerRef.current
    ) {
      window.clearTimeout(
        searchStateTimerRef.current,
      );

      searchStateTimerRef.current =
        null;
    }
  }, []);


const restoreSavedAppView =
  useCallback(
    async (user, restoreGeneration = navigationGenerationRef.current) => {
      if (navigationGenerationRef.current !== restoreGeneration) return;
      const cachedView = readCachedAppView(user?.id, user?.role);
      if (cachedView) {
        setActivePage(cachedView.activePage);
        setSearchQuery(cachedView.searchQuery ?? "");
        setActiveProfileUsername(cachedView.profileUsername ?? "");
      }
      const params = new URLSearchParams(window.location.search);
      const linkedUsername = params.get("view") === "messages" ? String(params.get("user") ?? "").trim() : "";
      if (linkedUsername && (cachedView?.activePage ?? "home") === "messages") setMessageToOpen(linkedUsername);
      if (linkedUsername) window.history.replaceState(null, "", window.location.pathname + window.location.hash);
    },
    [],
  );


const persistAppView =
  useCallback((state) => {
    if (currentUser) writeCachedAppView(currentUser.id, state, currentUser.role);
  }, [currentUser]);

  // Safety net: every persisted account-view change is saved from the
  // authoritative React state, even if a button bypasses a navigation helper.
  // Search typing is coalesced; page/profile changes are saved immediately.
  useEffect(() => {
    if (!currentUser?.id || currentUser.offline_only || !accountStateReady) {
      return undefined;
    }

    const state = {
      active_page: activePage,
      search_query: searchQuery,
      profile_username: activePage === "public-profile" ? activeProfileUsername : null,
    };
    const delay = activePage === "search" ? 350 : 0;
    const timer = window.setTimeout(() => persistAppView(state), delay);

    return () => window.clearTimeout(timer);
  }, [
    currentUser?.id,
    currentUser?.offline_only,
    accountStateReady,
    activePage,
    searchQuery,
    activeProfileUsername,
    persistAppView,
  ]);

  useEffect(() => {
  return () => {
    cancelPendingSearchSave();
  };
}, [
  cancelPendingSearchSave,
]);

  useEffect(() => {
    if (!currentUser?.id || currentUser.offline_only) {
      setAccountStateReady(true);
      return undefined;
    }
    setAccountStateReady(false);
    return bindAccountPlayback(currentUser.id, () => {
      setAccountStateReady(true);
    });
  }, [currentUser?.id, currentUser?.offline_only]);

  useEffect(() => {
    if (!currentUser?.id || currentUser.offline_only) return;
    void saveOfflineIdentity(currentUser).catch((error) => {
      console.warn("[HyperSynced] Unable to save offline account identity.", error);
    });
  }, [
    currentUser?.id,
    currentUser?.username,
    currentUser?.display_name,
    currentUser?.role,
    currentUser?.account_type,
    currentUser?.offline_only,
  ]);

  function handleLogout() {
  clearProfileSnapshot(currentUser?.id);
  clearMessagesListSnapshot(currentUser?.id);
  try {
    const conversationPrefix = "hypersynced.conversation-snapshot.v1:" + encodeURIComponent(String(currentUser?.id ?? "").trim()) + ":";
    for (let index = window.sessionStorage.length - 1; index >= 0; index -= 1) {
      const key = window.sessionStorage.key(index);
      if (key?.startsWith(conversationPrefix)) window.sessionStorage.removeItem(key);
    }
  } catch {
    // Conversation cache is optional; logout state reset still proceeds.
  }
  navigationGenerationRef.current += 1;
  cancelPendingSearchSave();

  /*
   * Keep the song/source/player bar,
   * but always leave it paused when the
   * account logs out.
   */
  player.pausePlayback();

  const offlineOwnerKey =
    getOfflineOwnerKey(
      currentUser,
    );

  if (offlineOwnerKey) {
    clearCachedLibraryScope(
      offlineOwnerKey,
    );

    void removeAllOfflineDownloadsForOwner(
      offlineOwnerKey,
    ).catch(
      () => {},
    );
  }

  logoutSession();

  setCurrentUser(null);
  setAccountStateReady(true);
  resetDownloadedPlaylistUpdates();
  setMessageToOpen("");
  setArtistToOpen("");
  resetMessageNotifications();
  setActivePage("home");
  setSearchQuery("");
  setActiveProfileUsername("");
  setAuthMode("signin");
  setAuthOpen(false);
}

  useEffect(() => {
    const onSessionRevoked = () => handleLogout();
    window.addEventListener("hypersync:session-revoked", onSessionRevoked);
    return () => window.removeEventListener("hypersync:session-revoked", onSessionRevoked);
  }, [currentUser]);

  const handleProfileUpdated =
  useCallback((profile) => {
    setCurrentUser((current) => {
      if (!current) {
        return current;
      }

      const updatedUser = {
        ...current,

        display_name:
          profile.display_name ??
          current.display_name,

        avatar_url:
          profile.avatar_url ?? null,
      };

      cacheUserProfile(
        updatedUser,
      );

      return updatedUser;
    });
  }, []);

    const pageTitle =
    activePage ===
    "public-profile"
      ? "Profile"
      : PAGE_TITLES[
          activePage
        ] ?? "HyperSynced";

  const appClassName = useMemo(
    () => (
      `app-shell ${
        compactMode
          ? "is-compact"
          : ""
      }`
    ),
    [compactMode],
  );

  useEffect(() => {
    if (entryAuthMode) {
      setCurrentUser(null);
      setAccountStateReady(true);
      setAuthMode(entryAuthMode);
      setAuthOpen(true);
      return undefined;
    }

    if (guestEntry) {
      setCurrentUser(null);
      setAccountStateReady(true);
      setAuthOpen(false);
      return undefined;
    }

    if (!shouldRestoreSession()) {
      // Treat a session-only login on reload as an explicit logout: clear
      // authenticated state and continue in the Guest shell, not the login overlay.
      clearProfileSnapshot(currentUser?.id);
      clearMessagesListSnapshot(currentUser?.id);
      navigationGenerationRef.current += 1;
      cancelPendingSearchSave();
      player.pausePlayback();
      void logoutSession();

      setCurrentUser(null);
      setAccountStateReady(true);
      resetDownloadedPlaylistUpdates();
      setMessageToOpen("");
      setArtistToOpen("");
      resetMessageNotifications();
      setActivePage("home");
      setSearchQuery("");
      setActiveProfileUsername("");
      setAuthMode("signin");
      setAuthOpen(false);
      return undefined;
    }

    let cancelled = false;
    // Capture before scheduling idle work so user navigation that happens
    // first invalidates this restore instead of being overwritten by it.
    const restoreGeneration =
      navigationGenerationRef.current;

    const syncSession = () => {
      setAccountStateReady(false);
      restoreSession().then(async (user) => {
        if (cancelled) {
          return;
        }

    if (user) {
      if (cancelled) return;

      // Render the authenticated app immediately. Neon app-view restoration
      // runs in the background and applies only if navigation has not changed.
      setCurrentUser(user);
      setAuthOpen(false);

      if (!user.offline_only) {
        void restoreSavedAppView(
          user,
          restoreGeneration,
        );
      }
      return;
      }
        setCurrentUser(null);
        setAccountStateReady(true);
        if (!readCachedUserProfile()) {
          setAuthOpen(true);
          return;
        }

        setAuthOpen(true);
      }).catch((error) => {
        if (!cancelled) {
          console.error("[HyperSynced] Unable to restore account session.", error);
          setAccountStateReady(true);
        }
      });
    };

    // Restore the authenticated account and its Neon-backed app view
    // immediately. Deferring this to an idle callback lets the default or
    // previously rendered page appear before the saved database state loads.
    syncSession();

    return () => {
      cancelled = true;
    };
}, [
  restoreSavedAppView,
]);

  const navigate =
  useCallback(
    (page) => {
      // Fetch the page bundle while switching views to avoid cold lazy imports.
      void preloadPage(page);
      navigationGenerationRef.current += 1;
      cancelPendingSearchSave();


      /*
       * Clicking Search while already
       * on Search acts like returning
       * to the main Search results.
       *
       * SearchPage uses this token to
       * close any playlist sub-view.
       */
      if (
        page === "search" &&
        activePage === "search"
      ) {
        setSearchResetToken(
          (current) =>
            current + 1,
        );
      }

      /*
 * Clicking Library while already
 * on Library returns to the main
 * Library playlist list.
 */
if (
  page === "library" &&
  activePage === "library"
) {
  setLibraryResetToken(
    (current) =>
      current + 1,
  );
}

/*
 * Clicking Messages while already
 * on Messages returns to the main
 * conversation list, matching Search.
 */
if (
  page === "messages" &&
  activePage === "messages"
) {
  setMessagesResetToken(
    (current) =>
      current + 1,
  );

  setMessageToOpen(
    "",
  );
}


      if (
        page !==
        "public-profile"
      ) {
        setActiveProfileUsername(
          "",
        );
      }


      setActivePage(
        page,
      );


      setStatusMessage(
        "",
      );


      persistAppView({
        active_page:
          page,

        search_query:
          searchQuery,

        profile_username:
          null,
      });
    },
    [
      activePage,
      cancelPendingSearchSave,
      persistAppView,
      searchQuery,
    ],
  );

  const openPlaylistFromSearch =
  useCallback(
    (playlistId) => {
      if (!playlistId) {
        return;
      }

      setPlaylistToOpen(
        String(
          playlistId,
        ),
      );

      navigate(
        "library",
      );
    },
    [
      navigate,
    ],
  );


const clearPlaylistToOpen =
  useCallback(
    () => {
      setPlaylistToOpen(
        null,
      );
    },
    [],
  );

  const clearArtistToOpen =
    useCallback(
      () => {
        setArtistToOpen(
          "",
        );
      },
      [],
    );


  const openArtistProfile =
    useCallback(
      (artistName) => {
        const cleanName =
          String(
            artistName ?? "",
          ).trim();

        if (!cleanName) {
          return;
        }

        navigationGenerationRef.current += 1;
        cancelPendingSearchSave();

        setArtistToOpen(
          cleanName,
        );

        setSearchQuery(
          cleanName,
        );

        setActiveProfileUsername(
          "",
        );

        setActivePage(
          "search",
        );

        persistAppView({
          active_page: "search",
          search_query: cleanName,
          profile_username: null,
        });

        setStatusMessage(
          "",
        );
      },
      [cancelPendingSearchSave, persistAppView],
    );

    const openUserProfile =
  useCallback(
    (username) => {
      navigationGenerationRef.current += 1;
      cancelPendingSearchSave();

      setActiveProfileUsername(
        username,
      );

      setActivePage(
        "public-profile",
      );

      setStatusMessage(
        "",
      );

      persistAppView({
        active_page:
          "public-profile",

        search_query:
          searchQuery,

        profile_username:
          username,
      });
    },
    [
      cancelPendingSearchSave,
      persistAppView,
      searchQuery,
    ],
  );

  const updateSearch =
  useCallback(
    (value) => {
      navigationGenerationRef.current += 1;
      setSearchQuery(
        value,
      );

      setActiveProfileUsername(
        "",
      );

      setActivePage(
        "search",
      );

      cancelPendingSearchSave();

      if (!currentUser) {
        return;
      }

      searchStateTimerRef.current =
        window.setTimeout(
          () => {
            searchStateTimerRef.current =
              null;

            persistAppView({
              active_page:
                "search",

              search_query:
                value,

              profile_username:
                null,
            });
          },
          400,
        );
    },
    [
      cancelPendingSearchSave,
      currentUser,
      persistAppView,
    ],
  );

  const updateTopbarSearch =
  useCallback(
    (value) => {
      if (
        activePage !==
        "search"
      ) {
        return;
      }

      updateSearch(
        value,
      );
    },
    [
      activePage,
      updateSearch,
    ],
  );


  const openSearchFromTopbar =
  useCallback(
    () => {
      if (
        activePage ===
        "search"
      ) {
        return;
      }

      navigate(
        "search",
      );
    },
    [
      activePage,
      navigate,
    ],
  );


  const openAuth = useCallback((mode = "signin") => {
    setAuthMode(mode);
    setAuthOpen(true);
  }, []);


  const {
    messageNotifications,
    notificationDetail,
    pushBusy,
    pushEnabled,
    refreshMessageNotifications,
    openNotificationDetail,
    closeNotificationDetail,
    deleteNotification,
    handleEnablePush,
    resetMessageNotifications,
  } = useMessageNotifications({
    currentUser,
    onRequireSignIn:
      () => {
        openAuth(
          "signin",
        );
      },
    onStatusMessage:
      setStatusMessage,
  });


  const openMessageUser =
  useCallback(
    (username) => {
      if (
        currentUser?.account_type !==
          "registered"
      ) {
        openAuth(
          "signin",
        );

        return;
      }

      const normalized =
        String(
          username ??
          "",
        ).trim();

      setMessageToOpen(
        normalized,
      );

      navigate(
        "messages",
      );
    },
    [
      currentUser?.account_type,
      navigate,
      openAuth,
    ],
  );


  const clearMessageToOpen =
  useCallback(
    () => {
      setMessageToOpen(
        "",
      );
    },
    [],
  );


  useEffect(() => {
    const handleMusicShare =
      (event) => {
        const item =
          normalizeSharedMusicItem(
            event?.detail,
          );

        if (!item) {
          return;
        }

        if (
          currentUser?.account_type !==
            "registered"
        ) {
          openAuth(
            "signin",
          );

          return;
        }

        setSharedMusicToSend(
          item,
        );

        setMessageToOpen(
          "",
        );

        setMessagesResetToken(
          (current) =>
            current + 1,
        );

        navigate(
          "messages",
        );
      };

    window.addEventListener(
      MUSIC_SHARE_REQUEST_EVENT,
      handleMusicShare,
    );

    return () => {
      window.removeEventListener(
        MUSIC_SHARE_REQUEST_EVENT,
        handleMusicShare,
      );
    };
  }, [
    currentUser?.account_type,
    navigate,
    openAuth,
  ]);


  const clearSharedMusicToSend =
    useCallback(
      () => {
        setSharedMusicToSend(
          null,
        );
      },
      [],
    );


  const openSharedMusicFromMessage =
    useCallback(
      (
        rawItem,
      ) => {
        const item =
          normalizeSharedMusicItem(
            rawItem,
          );

        if (!item) {
          return;
        }

        setPlaylistToOpen(
          null,
        );

        updateSearch(
          sharedMusicSearchQuery(
            item,
          ),
        );
      },
      [
        updateSearch,
      ],
    );


  const handleInstallApp =
  useCallback(
    async () => {
      const result =
        await requestPwaInstall();

      setInstallState(
        result?.state ??
        getPwaInstallState(),
      );

      if (
        result?.status ===
          "accepted" ||
        result?.status ===
          "installed"
      ) {
        setStatusMessage(
          result?.systemReady
            ? "HyperSynced installed. Offline app system is ready."
            : "HyperSynced installed.",
        );

        setInstallHelpMode(
          "",
        );

        return;
      }

      if (
        result?.status ===
          "dismissed"
      ) {
        setStatusMessage(
          "App installation was canceled.",
        );

        return;
      }

      if (
        result?.status ===
          "insecure"
      ) {
        setStatusMessage(
          "App installation requires HTTPS or localhost.",
        );

        return;
      }

      if (
        result?.systemReady
      ) {
        setStatusMessage(
          result?.status ===
            "manual-ios"
            ? "Offline app system downloaded. Finish Add to Home Screen."
            : "Offline app system downloaded. Finish installing from your browser.",
        );
      }

      setInstallHelpMode(
        result?.status ===
          "manual-ios"
          ? "manual-ios"
          : "manual",
      );
    },
    [],
  );

  useEffect(() => {
    if (installRequested && !installRequestHandledRef.current) {
      installRequestHandledRef.current = true;
      void handleInstallApp();
    }
  }, [installRequested, handleInstallApp]);


  useEffect(() => {
    const serviceWorker =
      globalThis.navigator
        ?.serviceWorker;

    if (
      !serviceWorker
    ) {
      return undefined;
    }

    const handleWorkerMessage =
      (event) => {
        if (
          event.data?.type !==
            "HYPERSYNC_OPEN_MESSAGE"
        ) {
          return;
        }

        openMessageUser(
          event.data?.username,
        );
      };

    serviceWorker.addEventListener(
      "message",
      handleWorkerMessage,
    );

    return () => {
      serviceWorker.removeEventListener(
        "message",
        handleWorkerMessage,
      );
    };
  }, [
    openMessageUser,
  ]);


  const openSignIn = useCallback(() => {
    openAuth("signin");
  }, [openAuth]);

  const toggleCompact = useCallback(() => {
    setCompactMode((value) => !value);
  }, []);

  const handleAuthenticated =
  useCallback(
    async (user) => {
      cancelPendingSearchSave();
      setAccountStateReady(false);

      const restoreGeneration =
        navigationGenerationRef.current;

      // Switch the shell to the authenticated identity immediately. Account
      // view restoration is a background task; it must never hold the user in
      // the guest shell while a remote app-state request is pending.
      setCurrentUser(user);
      setAuthOpen(false);

      if (!user.offline_only) {
        void restoreSavedAppView(
          user,
          restoreGeneration,
        );
      }
    },
    [
      cancelPendingSearchSave,
      restoreSavedAppView,
    ],
  );

  const closeAuth = useCallback(() => {
    setAuthOpen(false);
  }, []);

  const continueAsGuest = useCallback(() => {
    setAuthOpen(false);
  }, []);

  return (
    <div className={appClassName}>
      <HexBackdrop idPrefix="auth-overlay-background" />

<DesktopSidebar
  activePage={activePage}
  currentUser={currentUser}
  onPreloadPage={preloadPage}
  onNavigate={navigate}
  onOpenAuth={() => {
    openAuth("signin");
  }}
/>

      <section className="main-workspace">
      <MobileHeader
    title={PAGE_TITLES[activePage]}
    currentUser={currentUser}
    onNavigate={navigate}
    onOpenAuth={openAuth}
    playlistUpdate={
      activePlaylistUpdate
    }
    onDownloadPlaylistUpdate={() => {
      void downloadActivePlaylistUpdate();
    }}
    onDismissPlaylistUpdate={
      dismissPlaylistUpdate
    }
    messageNotifications={
      messageNotifications
    }
    onOpenMessage={
      openMessageUser
    }
    onOpenNotification={
      openNotificationDetail
    }
    onDeleteNotification={
      deleteNotification
    }
    onEnablePush={() => {
      void handleEnablePush();
    }}
    pushBusy={
      pushBusy
    }
    pushEnabled={
      pushEnabled
    }
    />

        <DesktopTopbar
          activePage={activePage}
          searchQuery={searchQuery}
          onSearchChange={updateTopbarSearch}
          onSearchFocus={openSearchFromTopbar}
          currentUser={currentUser}
          onNavigate={navigate}
          onOpenAuth={() => {
            openAuth("signin");
          }}
        />

        <main className="main-content" onScroll={(event) => {
          if (activePage === "total-played") totalPlayedScrollPositionRef.current = event.currentTarget.scrollTop;
        }}>
          <MainPage
            activePage={activePage}
            currentUser={currentUser}
            searchResetToken={searchResetToken}
            libraryResetToken={libraryResetToken}
            messagesResetToken={messagesResetToken}
            playlistToOpen={
            playlistToOpen
            }

            onOpenPlaylist={
            openPlaylistFromSearch
            }

            onPlaylistOpened={
            clearPlaylistToOpen
            }
            artistToOpen={
              artistToOpen
            }
            onArtistOpened={
              clearArtistToOpen
            }
            onOpenArtist={
              openArtistProfile
            }
            profileUsername={
              activeProfileUsername
            }
            onProfileUpdated={
              handleProfileUpdated
            }
            onOpenProfile={
              openUserProfile
            }
            onMessageUser={
              openMessageUser
            }
            messageUsername={
              messageToOpen
            }
            onMessageUsernameHandled={
              clearMessageToOpen
            }
            sharedMusicToSend={
              sharedMusicToSend
            }
            onSharedMusicHandled={
              clearSharedMusicToSend
            }
            onOpenSharedMusic={
              openSharedMusicFromMessage
            }
            onMessageNotificationsChanged={
              refreshMessageNotifications
            }
            onNavigate={navigate}
            onOpenAuth={() => {
              openAuth("signin");
            }}
            onLogout={handleLogout}
            query={searchQuery}
            onQueryChange={updateSearch}
            compactMode={compactMode}
            onToggleCompact={() => {
              setCompactMode(
                (value) => !value,
              );
            }}
            statusMessage={statusMessage}
            onStatusMessage={setStatusMessage}
            activePlaylistDownloads={
              activePlaylistDownloads
            }
            installState={
              installState
            }
            onInstallApp={
              handleInstallApp
            }

          />
        </main>
      </section>

      <DesktopRightRail
        currentUser={
          currentUser
        }
        onOpenAuth={
          openSignIn
        }


      />
      {<PlayerBar
        playlistUpdate={
          activePlaylistUpdate
        }
        onDownloadPlaylistUpdate={() => {
          void downloadActivePlaylistUpdate();
        }}
        onDismissPlaylistUpdate={
          dismissPlaylistUpdate
        }
        currentUser={
          currentUser
        }
        onOpenAuth={() => {
          openAuth("signin");
        }}
        messageNotifications={
          messageNotifications
        }
        onOpenMessage={
          openMessageUser
        }
        onOpenNotification={
          openNotificationDetail
        }
        onDeleteNotification={
          deleteNotification
        }
        onRefreshNotifications={
          refreshMessageNotifications
        }
        onEnablePush={() => {
          void handleEnablePush();
        }}
        pushBusy={
          pushBusy
        }
        pushEnabled={
          pushEnabled
        }
        installState={
          installState
        }
        onInstallApp={
          handleInstallApp
        }

        onOpenPlayerDetails={() => {
          setMobilePlayerDetailsLoaded(true);
          setMobilePlayerDetailsOpen(true);
        }}
      />}

      {mobilePlayerDetailsLoaded ? (
        <Suspense fallback={null}>
          <MobilePlayerDetails
            open={mobilePlayerDetailsOpen}
            onClose={() => {
              setMobilePlayerDetailsOpen(false);
            }}
          />
        </Suspense>
      ) : null}

      {statusMessage && (!isAdminUser(currentUser) || !isAutomatedStatusMessage(statusMessage)) ? (
        <div className="hs-global-status-toast" role="status" aria-live="polite">
          {statusMessage}
        </div>
      ) : null}

      <MobileBottomNav
        activePage={activePage}
        onPreloadPage={preloadPage}
        onNavigate={navigate}
        currentUser={
          currentUser
        }
      />

      {mobileSeekFeedback ? (
        <div
          className={
            mobileSeekFeedback.side ===
              "back"
              ? "mobile-seek-feedback mobile-seek-feedback--back"
              : "mobile-seek-feedback mobile-seek-feedback--forward"
          }
          aria-hidden="true"
        >
          <strong>
            {mobileSeekFeedback.label}
          </strong>

          <span>
            seconds
          </span>
        </div>
      ) : null}

{installHelpMode ? (
  <Suspense fallback={null}>
    <AppInstallModal
      open
      mode={installHelpMode}
      onClose={() => {
        setInstallHelpMode("");
      }}
    />
  </Suspense>
) : null}

{notificationDetail ? (
  <Suspense fallback={null}>
    <NotificationDetailOverlay
      notification={notificationDetail}
      onClose={closeNotificationDetail}
      onOpenMessage={openMessageUser}
      onOpenSharedMusic={openSharedMusicFromMessage}
    />
  </Suspense>
) : null}

{authOpen ? (
  <Suspense fallback={null}>
    <AuthOverlay
      open
      mode={authMode}
      onModeChange={setAuthMode}
      onClose={() => {
        setAuthOpen(false);
      }}
      onAuthenticated={handleAuthenticated}
      onForgotPassword={() => {
        setAuthOpen(false);
        setRecoveryOpen(true);
      }}
      onGuest={() => {
        setAuthOpen(false);
      }}
    />
  </Suspense>
) : null}

<PasswordRecoveryOverlay
  open={
    recoveryOpen
  }
  onClose={() => {
    setRecoveryOpen(false);
  }}
  onBackToSignIn={() => {
    setRecoveryOpen(false);
    openAuth("signin");
  }}
  onAuthenticated={
    handleAuthenticated
  }
  onPasswordReset={() => {
    setCurrentUser(null);
    resetMessageNotifications();
  }}
/>
    </div>
  );
}
