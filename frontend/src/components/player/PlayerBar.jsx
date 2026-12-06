import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import * as player from
  "../../audioPlayer.js";

import { isAdminUser } from "../../utils/user.js";


import useTrackActionMenu from
  "../../hooks/useTrackActionMenu.js";

import TrackActionMenu from
  "../music/TrackActionMenu.jsx";

import Icon from
  "../ui/Icon.jsx";

import MessageNotificationPanel from
  "../ui/MessageNotificationPanel.jsx";


import TrackArtwork from
  "../ui/TrackArtwork.jsx";


export default function PlayerBar({
  playlistUpdate,
  onDownloadPlaylistUpdate,
  onDismissPlaylistUpdate,
  milestoneNotification,
  onDismissMilestoneNotification,
  currentUser,
  onOpenAuth,
  messageNotifications,
  onOpenMessage,
  onOpenNotification,
  onDeleteNotification,
  onRefreshNotifications,
  onNavigate,
  onEnablePush,
  pushBusy,
  pushEnabled,
  installState,
  onInstallApp,
  onOpenPlayerDetails,
}) {
  const trackActionMenu =
    useTrackActionMenu();

  const [
    notificationsOpen,
    setNotificationsOpen,
  ] = useState(false);

  const [volumeOpen, setVolumeOpen] = useState(false);
  const [volume, setVolume] = useState(() => {
    try {
      const stored = window.localStorage.getItem("hypersynced-player-volume");
      if (stored !== null && stored.trim() !== "") {
        const saved = Number(stored);
        if (Number.isFinite(saved)) return Math.max(0, Math.min(1, saved));
      }
      return Number(player.getState()?.volume ?? 1);
    } catch {
      return Number(player.getState()?.volume ?? 1);
    }
  });

  const volumeHideTimerRef = useRef(null);
  const keepVolumeDialOpenForAdjustment = () => {
    setVolumeOpen(true);
    if (volumeHideTimerRef.current !== null) window.clearTimeout(volumeHideTimerRef.current);
    volumeHideTimerRef.current = window.setTimeout(() => {
      setVolumeOpen(false);
      volumeHideTimerRef.current = null;
    }, 1000);
  };

  useEffect(() => () => {
    if (volumeHideTimerRef.current !== null) window.clearTimeout(volumeHideTimerRef.current);
    volumeHideTimerRef.current = null;
  }, []);

  useEffect(() => {
    player.setVolume(volume);
    try {
      window.localStorage.setItem("hypersynced-player-volume", String(volume));
    } catch {
      // Volume remains functional when storage is unavailable.
    }
  }, [volume]);

  useEffect(() => {
    const handlePlaybackKeys = (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented) return;
      // A delivered keydown already proves the browser window has keyboard focus.
      // Do not gate keyboard support on the primary pointer: touchscreen laptops
      // and desktop devices with multiple input types can report pointer: coarse.

      const target = event.target;
      const editable = target instanceof Element && target.closest("input:not(.desktop-player-volume-dial__input), textarea, select, [contenteditable='true'], [role='textbox']");
      if (editable) return;

      if (event.key === "ArrowUp" || event.key === "ArrowDown") {
        event.preventDefault();
        keepVolumeDialOpenForAdjustment();
        const delta = event.key === "ArrowUp" ? 0.05 : -0.05;
        setVolume((current) => Math.max(0, Math.min(1, Math.round((current + delta) * 100) / 100)));
        return;
      }

      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        const current = player.getState();
        if (!current?.trackId) return;
        event.preventDefault();
        const position = Number.isFinite(current.currentTime) ? current.currentTime : 0;
        const duration = Number.isFinite(current.duration) && current.duration > 0 ? current.duration : Infinity;
        const delta = event.key === "ArrowLeft" ? -5 : 5;
        const nextPosition = Math.max(0, Math.min(duration, position + delta));
        player.seekTo(nextPosition);
      }
    };

    window.addEventListener("keydown", handlePlaybackKeys, true);
    return () => window.removeEventListener("keydown", handlePlaybackKeys, true);
  }, []);


  const playerDetailsPressTimerRef =
    useRef(null);

  const playerDetailsPointerRef =
    useRef(null);

  const playerSwipeStartRef = useRef(null);

  const [
    state,
    setState,
  ] = useState(() => ({
    src: null,
    paused: true,
    currentTime: 0,
    duration: 0,
  }));


  useEffect(() => {
    const unsub =
      player.subscribe(
        (nextState) => {
          setState(
            nextState,
          );
        },
      );

    return unsub;
  }, []);


  const toggle = useCallback(async () => {
    try { await player.togglePlay(); } catch {
      // Browser autoplay restrictions can prevent playback.
    }
  }, []);

  const formatTime = (t) => {
    if (
      !isFinite(t) ||
      t <= 0
    ) {
      return "0:00";
    }

    const mins =
      Math.floor(
        t / 60,
      );

    const secs =
      Math.floor(
        t % 60,
      )
        .toString()
        .padStart(
          2,
          "0",
        );

    return `${mins}:${secs}`;
  };

  const currentQueueTrack =
    Array.isArray(
      state.queue,
    ) &&
    Number.isInteger(
      state.queueIndex,
    )
      ? state.queue[
          state.queueIndex
        ] ??
        null
      : null;

  const displayTrackId =

    state.trackId ??
    null;

  const displayTitle =

    state.title ??
    currentQueueTrack?.meta
      ?.title ??
    "";

  const displayArtist =

    state.artist ??
    currentQueueTrack?.meta
      ?.artist ??
    "";

  const displayAlbum =

    state.album ??
    currentQueueTrack?.meta
      ?.album ??
    "";

  const displayArtworkUrl =

    state.artworkUrl ??
    currentQueueTrack?.meta
      ?.artworkUrl ??
    null;

  const titleText =
    displayTitle ||
    (
      state.src
        ? decodeURIComponent(
            state.src.replace(
              /.*\//,
              "",
            ),
          )
        : "Nothing playing"
    );

  const subtitleText = displayArtist
    ? [displayArtist, displayAlbum].filter(Boolean).join(" • ")
    : displayTrackId ? "Now playing" : "Select a track to start listening";
  const effectivePaused = Boolean(state.paused);
  const canControl = Boolean(state.trackId || state.src);
  const effectiveDuration = state.duration > 0 ? state.duration : 0;

  const progressMax =
    effectiveDuration > 0
      ? effectiveDuration
      : 1;

  const effectiveCurrentTime = state.currentTime || 0;

  const progressValue =
    Math.min(
      Math.max(
        effectiveCurrentTime,
        0,
      ),
      progressMax,
    );

  const handlePrevious = () => { void player.skipToPrevious(); };
  const handleNext = () => { void player.skipToNext(); };
  const handleSeek = (value) => { player.seekTo(value); };

  const clearPlayerDetailsPress =
    useCallback(
      () => {
        if (
          playerDetailsPressTimerRef
            .current
        ) {
          window.clearTimeout(
            playerDetailsPressTimerRef
              .current,
          );

          playerDetailsPressTimerRef.current =
            null;
        }

        playerDetailsPointerRef.current =
          null;
      },
      [],
    );


  useEffect(() => {
    return () => {
      clearPlayerDetailsPress();
    };
  }, [
    clearPlayerDetailsPress,
  ]);


  const handlePlayerDetailsPointerDown =
    useCallback(
      (event) => {
        if (
          event.pointerType !==
            "touch" ||
          !onOpenPlayerDetails ||
          (
            !displayTrackId &&
            !state.queue?.length
          )
        ) {
          return;
        }

        if (
          event.target instanceof
            Element &&
          event.target.closest(
            [
              "button",
              "input",
              "a[href]",
              "[role='button']",
              "[role='slider']",
            ].join(", "),
          )
        ) {
          return;
        }

        clearPlayerDetailsPress();

        const pointer = {
          pointerId:
            event.pointerId,
          x:
            event.clientX,
          y:
            event.clientY,
        };

        playerDetailsPointerRef.current =
          pointer;

        playerDetailsPressTimerRef.current =
          window.setTimeout(
            () => {
              playerDetailsPressTimerRef.current =
                null;

              playerDetailsPointerRef.current =
                null;

              try {
                navigator.vibrate?.(
                  10,
                );
              } catch {
                // Haptics are optional.
              }

              onOpenPlayerDetails();
            },
            520,
          );
      },
      [
        clearPlayerDetailsPress,
        displayTrackId,
        onOpenPlayerDetails,
        state.queue?.length,
      ],
    );


  const handlePlayerDetailsPointerMove =
    useCallback(
      (event) => {
        const pointer =
          playerDetailsPointerRef
            .current;

        if (
          !pointer ||
          pointer.pointerId !==
            event.pointerId
        ) {
          return;
        }

        const movedX =
          Math.abs(
            event.clientX -
              pointer.x,
          );

        const movedY =
          Math.abs(
            event.clientY -
              pointer.y,
          );

        if (
          movedX > 12 ||
          movedY > 12
        ) {
          clearPlayerDetailsPress();
        }
      },
      [
        clearPlayerDetailsPress,
      ],
    );


  const currentTrackAction =
    displayTrackId
      ? {
          id:
            displayTrackId,
          title:
            displayTitle,
          artist:
            displayArtist,
          album:
            displayAlbum,
          audio_url:

            currentQueueTrack?.meta
              ?.audioUrl ??
            null,
          artwork_url:
            displayArtworkUrl,
          mime_type:

            state.mimeType ??
            currentQueueTrack?.meta
              ?.mimeType ??
            null,
          file_size:

            state.fileSize ??
            currentQueueTrack?.meta
              ?.fileSize ??
            null,
          media_version:

            state.mediaVersion ??
            currentQueueTrack?.meta
              ?.mediaVersion ??
            null,
          artwork_version:

            state.artworkVersion ??
            currentQueueTrack?.meta
              ?.artworkVersion ??
            null,
          duration_seconds:

            state.durationSeconds ??
            currentQueueTrack?.meta
              ?.durationSeconds ??
            null,
        }
      : null;

  const currentTrackMenuTriggerProps =
    currentTrackAction
      ? trackActionMenu.getTriggerProps(
          currentTrackAction,
        )
      : {};

  const volumeNeedleAngle = (135 + volume * 270) * Math.PI / 180;
  const volumeNeedleCos = Math.cos(volumeNeedleAngle);
  const volumeNeedleSin = Math.sin(volumeNeedleAngle);
  const volumeNeedlePerpX = -volumeNeedleSin;
  const volumeNeedlePerpY = volumeNeedleCos;
  const volumeNeedleTipX = 60 + 39 * volumeNeedleCos;
  const volumeNeedleTipY = 60 + 39 * volumeNeedleSin;
  const volumeNeedleBaseX = 60 + 5 * volumeNeedleCos;
  const volumeNeedleBaseY = 60 + 5 * volumeNeedleSin;
  const volumeNeedlePath = `M ${volumeNeedleTipX} ${volumeNeedleTipY} L ${volumeNeedleBaseX + 2.7 * volumeNeedlePerpX} ${volumeNeedleBaseY + 2.7 * volumeNeedlePerpY} L ${volumeNeedleBaseX - 2.7 * volumeNeedlePerpX} ${volumeNeedleBaseY - 2.7 * volumeNeedlePerpY} Z`;

  return (
    <section
      className="player-bar"
      aria-label="Player"
      onPointerDown={
        handlePlayerDetailsPointerDown
      }
      onPointerMove={
        handlePlayerDetailsPointerMove
      }
      onPointerUp={(event) => {
        const start = playerSwipeStartRef.current;
        playerSwipeStartRef.current = null;
        clearPlayerDetailsPress();
        if (!start || start.pointerId !== event.pointerId || start.pointerType !== "touch") return;
        const dx = event.clientX - start.x;
        const dy = event.clientY - start.y;
        if (Math.abs(dx) < 48 || Math.abs(dy) > 65) return;
        if (event.target instanceof Element && event.target.closest("button, input, a, [role='button']")) return;
        if (dx < 0) handleNext();
        else handlePrevious();
      }}
      onPointerCancel={() => {
        playerSwipeStartRef.current = null;
        clearPlayerDetailsPress();
      }}
      onPointerDownCapture={(event) => {
        if (event.pointerType === "touch") {
          playerSwipeStartRef.current = {
            pointerId: event.pointerId,
            pointerType: event.pointerType,
            x: event.clientX,
            y: event.clientY,
          };
        }
      }}
    >

      {/* =================================================
          LEFT - CURRENT TRACK
          ================================================= */}

      <div
        className="player-bar__track"
        onContextMenu={(event) => {
          const nativeEvent =
            event.nativeEvent;

          if (
            nativeEvent
              ?.pointerType ===
                "touch" ||
            nativeEvent
              ?.sourceCapabilities
              ?.firesTouchEvents
          ) {
            event.preventDefault();
            event.stopPropagation();
            return;
          }

          currentTrackMenuTriggerProps
            .onContextMenu
            ?.(
              event,
            );
        }}
      >

        <TrackArtwork
          src={displayArtworkUrl}
          trackId={currentQueueTrack?.id}
          artworkVersion={currentQueueTrack?.meta?.artworkVersion}
          artworkSourceUrl={currentQueueTrack?.meta?.artworkSourceUrl}
          artworkSourceExpiresAt={currentQueueTrack?.meta?.artworkSourceExpiresAt}
          alt={titleText}
          variant={1}
          priority
        />

        <span>

          <strong>
            {titleText}
          </strong>

          <small>
            {subtitleText}
          </small>

        </span>

      </div>


      {/* =================================================
          CENTER - CONTROLS + PROGRESS
          ================================================= */}

      <div className="player-bar__center">

        <div className="desktop-player-controls">

          <button
            type="button"
            onClick={
              handlePrevious
            }
            disabled={!canControl}
            aria-label="Previous"
          >
            <Icon
              name="previous"
              size={17}
            />
          </button>


          <button
            className="desktop-player-controls__main"
            type="button"
            onClick={toggle}
            disabled={!canControl}
            aria-label={
              effectivePaused
                ? "Play"
                : "Pause"
            }
          >
            <Icon
              name={
                effectivePaused
                  ? "play"
                  : "pause"
              }
              size={20}
            />
          </button>


          <button
            type="button"
            onClick={
              handleNext
            }
            disabled={!canControl}
            aria-label="Next"
          >
            <Icon
              name="next"
              size={17}
            />
          </button>

        </div>


        <div className="desktop-progress">

          <span>
            {formatTime(
              effectiveCurrentTime,
            )}
          </span>


          <input
  type="range"
  min="0"
  max={progressMax}
  step="0.1"
  value={progressValue}
  disabled={!canControl}
  aria-label="Playback progress"
  style={{
    "--player-progress":
      `${
        progressMax > 0
          ? (
              progressValue /
              progressMax
            ) * 100
          : 0
      }%`,
  }}
  onChange={(event) => {
    const value =
      Number(
        event.target.value,
      );

    handleSeek(
      value,
    );
  }}
/>


          <span>
            {formatTime(
              effectiveDuration,
            )}
          </span>

        </div>

      </div>


      <div className="player-bar__right">
        <div className="desktop-player-volume-center">
          <button
            type="button"
            className="icon-button desktop-player-volume-button"
            aria-label="Adjust volume"
            aria-expanded={volumeOpen}
            aria-controls="desktop-player-volume-dial"
            onClick={() => setVolumeOpen((open) => !open)}
            title="Volume"
          >
            <Icon name="volume" size={18} />
          </button>
          {volumeOpen ? (
            <div className="desktop-player-volume-panel" id="desktop-player-volume-dial" role="group" aria-label="Player volume">
              <div className="desktop-player-volume-dial">
                <svg className="desktop-player-volume-dial__face" viewBox="0 0 120 120" aria-hidden="true">
                  <defs>
                    <radialGradient id="hs-volume-metal" cx="34%" cy="27%" r="78%">
                      <stop offset="0%" stopColor="#ffffff" /><stop offset="34%" stopColor="#dce1e3" />
                      <stop offset="68%" stopColor="#9ca5aa" /><stop offset="88%" stopColor="#59636a" /><stop offset="100%" stopColor="#20282d" />
                    </radialGradient>
                  </defs>
                  <circle cx="60" cy="60" r="57" fill="#171e22" stroke="#89949a" strokeWidth="2" />
                  <circle cx="60" cy="60" r="51" fill="url(#hs-volume-metal)" stroke="#d0d7da" strokeWidth="1.5" />
                  <circle cx="60" cy="60" r="44" fill="none" stroke="rgba(255,255,255,.28)" strokeWidth="1" />
                  {Array.from({ length: 101 }, (_, index) => {
                    const angle = (135 + (270 * index) / 100) * Math.PI / 180;
                    const x = 60 + 49 * Math.cos(angle);
                    const y = 60 + 49 * Math.sin(angle);
                    const active = index <= Math.round(volume * 100);
                    return <circle key={index} cx={x} cy={y} r={active ? 2.35 : 2} className={active ? "desktop-player-volume-dial__tick is-lit" : "desktop-player-volume-dial__tick"} />;
                  })}
                  <path d={volumeNeedlePath} fill="#05090c" stroke="#1b252b" strokeWidth="0.8" strokeLinejoin="round" />
                  <circle cx="60" cy="60" r="5" fill="#05090c" stroke="#65727a" strokeWidth="1" />
                  <text x="7" y="111" className="desktop-player-volume-dial__label">MIN</text>
                  <text x="113" y="111" textAnchor="end" className="desktop-player-volume-dial__label">MAX</text>
                </svg>
                <input className="desktop-player-volume-dial__input" type="range" min="0" max="1" step="0.01" value={volume} onPointerDown={() => setVolumeOpen(true)} onPointerUp={keepVolumeDialOpenForAdjustment} onPointerCancel={keepVolumeDialOpenForAdjustment} onChange={(event) => { setVolume(Number(event.target.value)); keepVolumeDialOpenForAdjustment(); }} aria-label="Volume" aria-valuetext={Math.round(volume * 100) + " percent"} />
              </div>
              <span>{Math.round(volume * 100)}%</span>
            </div>
          ) : null}
        </div>

        <div className="desktop-player-notification-center">
          <button
            type="button"
            className="icon-button desktop-player-notification-button"
            aria-label="Open notifications"
            aria-expanded={
              notificationsOpen
            }
            onClick={() => {
              if (
                currentUser?.account_type !==
                  "registered"
              ) {
                onOpenAuth?.();
                return;
              }

              setNotificationsOpen(
                (open) => {
                  const nextOpen = !open;
                  if (nextOpen) {
                    void onRefreshNotifications?.();
                  }
                  return nextOpen;
                },
              );
            }}
          >
            <Icon
              name="bell"
              size={18}
            />

            {(messageNotifications?.unread_count || playlistUpdate || milestoneNotification) ? (
              <span
                className="icon-button__dot"
                aria-hidden="true"
              />
            ) : null}
          </button>

          {notificationsOpen ? (
            <div
              className="desktop-player-notification-panel"
              role="region"
              aria-label="Notifications"
            >
              <MessageNotificationPanel
                data={
                  messageNotifications
                }
                isAdmin={isAdminUser(currentUser)}
                playlistUpdate={playlistUpdate}
                onDownloadPlaylistUpdate={onDownloadPlaylistUpdate}
                onDismissPlaylistUpdate={onDismissPlaylistUpdate}
                milestoneNotification={milestoneNotification}
                onDismissMilestoneNotification={onDismissMilestoneNotification}
                onOpenNotification={(
                  notification,
                ) => {
                  setNotificationsOpen(
                    false,
                  );

                  onOpenNotification?.(
                    notification,
                  );
                }}
                onDeleteNotification={
                  onDeleteNotification
                }
                onNavigate={onNavigate}
                onEnablePush={
                  onEnablePush
                }
                pushBusy={
                  pushBusy
                }
                pushEnabled={
                  pushEnabled
                }
              />
            </div>
          ) : null}
        </div>

        {!installState?.installed ? (
          <button
            type="button"
            className="icon-button desktop-player-install-button"
            onClick={
              onInstallApp
            }
            disabled={
              installState?.preparing
            }
            aria-label={
              installState?.preparing
                ? "Preparing HyperSynced offline app"
                : "Download and install HyperSynced app"
            }
            title={
              installState?.preparing
                ? "Preparing offline app..."
                : "Download and install HyperSynced"
            }
          >
            <Icon
              name="download"
              size={18}
            />
          </button>
        ) : null}
      </div>


      {/* =================================================
          MOBILE CONTROL
          ================================================= */}

      <div className="mobile-player-actions">
        <button
          className="mobile-player-control"
          type="button"
          onClick={toggle}
          disabled={!canControl}
          aria-label="Playback"
        >
          <Icon
            name={
              effectivePaused
                ? "play"
                : "pause"
            }
            size={19}
          />
        </button>

      </div>


      <TrackActionMenu
        menu={
          trackActionMenu.menu
        }
        onClose={
          trackActionMenu.closeMenu
        }
        currentUser={
          currentUser
        }
        onRequireAuth={
          onOpenAuth
        }
      />


    </section>
  );
}

// -----------------------------------------------------------------------------
// Authentication
// -----------------------------------------------------------------------------
