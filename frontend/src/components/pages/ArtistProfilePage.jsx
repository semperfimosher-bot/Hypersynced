import {
  useCallback,
  useEffect,
  useState,
} from "react";

import * as player from
  "../../audioPlayer.js";

import {
  followArtist,
  getArtistProfile,
  getCachedArtistProfile,
  getArtistFollowers,
  getArtistListeners,
  unfollowArtist,
} from "../../artistApi.js";

import {
  resolveArtworkUrl,
} from "../../artworkUrl.js";

import useOnlineStatus from
  "../../hooks/useOnlineStatus.js";

import useTrackActionMenu from
  "../../hooks/useTrackActionMenu.js";

import Icon from "../ui/Icon.jsx";
import OfflineNotice from
  "../ui/OfflineNotice.jsx";
import TrackArtwork from
  "../ui/TrackArtwork.jsx";
import SearchArtworkImage from "../search/SearchArtworkImage.jsx";

import TrackActionMenu from
  "../music/TrackActionMenu.jsx";


function statValue(
  value,
) {
  return new Intl.NumberFormat(
    undefined,
    {
      notation:
        Number(value) >= 10000
          ? "compact"
          : "standard",
      maximumFractionDigits: 1,
    },
  ).format(
    Number(value) || 0,
  );
}


function formatTrackDuration(
  seconds,
) {
  const value =
    Number(
      seconds,
    );

  if (
    !Number.isFinite(
      value,
    )
    || value <= 0
  ) {
    return "--:--";
  }

  const minutes =
    Math.floor(
      value / 60,
    );

  const remainder =
    Math.floor(
      value % 60,
    )
      .toString()
      .padStart(
        2,
        "0",
      );

  return (
    `${minutes}:${remainder}`
  );
}


function formatReleaseDate(
  value,
) {
  if (!value) {
    return "";
  }

  const date =
    new Date(
      value,
    );

  if (
    Number.isNaN(
      date.getTime(),
    )
  ) {
    return "";
  }

  return date.toLocaleDateString(
    [],
    {
      year:
        "numeric",
      month:
        "short",
      day:
        "numeric",
    },
  );
}



export default function ArtistProfilePage({
  artistName,
  currentUser,
  onOpenAuth,
  onOpenRelease,
}) {
  const online =
    useOnlineStatus();

  const trackActionMenu =
    useTrackActionMenu();

  const [
    playbackState,
    setPlaybackState,
  ] = useState(
    () => player.getState(),
  );

  const currentTrackId =
    playbackState?.trackId
      ? String(
          playbackState.trackId,
        )
      : null;

  const [
    profile,
    setProfile,
  ] = useState(null);

  const [
    loading,
    setLoading,
  ] = useState(true);

  const [
    error,
    setError,
  ] = useState("");

  const [
    followBusy,
    setFollowBusy,
  ] = useState(false);

  const [statsPage, setStatsPage] = useState(null);
  const [statsData, setStatsData] = useState(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsError, setStatsError] = useState("");

  const artistCacheOwner = currentUser?.id ? String(currentUser.id) : "guest";
  const artworkUrl = resolveArtworkUrl(profile?.albums?.find((album) => album?.artwork_url)?.artwork_url ?? profile?.tracks?.find((track) => track?.artwork_url)?.artwork_url ?? profile?.artwork_url);

  const load =
    useCallback(
      async () => {
        if (!artistName) {
          setLoading(false);
          return;
        }

        const cachedProfile = getCachedArtistProfile(artistName, artistCacheOwner);
        setProfile(cachedProfile);
        setLoading(!cachedProfile);
        setError("");
        if (!online) return;

        try {
          const nextProfile = await getArtistProfile(artistName, artistCacheOwner);
          setProfile(nextProfile);
          setLoading(false);
        } catch (loadError) {
          if (!cachedProfile) {
            setError(
              loadError instanceof Error
                ? loadError.message
                : "Unable to load artist.",
          );
          }
          setLoading(false);
        }
      },
      [
        artistName,
        artistCacheOwner,
        online,
      ],
    );


  useEffect(() => {
    void load();
  }, [
    load,
  ]);

  useEffect(() => {
    setStatsPage(null);
    setStatsData(null);
  }, [artistName]);

  useEffect(() => {
    if (statsPage) {
      const mainContent = document.querySelector(".main-content");
      if (mainContent) mainContent.scrollTop = 0;
    }
  }, [statsPage]);

  useEffect(() => {
    if (statsPage !== "followers" && statsPage !== "listeners") {
      setStatsData(null);
      setStatsLoading(false);
      setStatsError("");
      return undefined;
    }

    let cancelled = false;
    setStatsLoading(true);
    setStatsError("");
    const request = statsPage === "followers"
      ? getArtistFollowers(artistName)
      : getArtistListeners(artistName);

    request.then((data) => {
      if (!cancelled) setStatsData(data);
    }).catch((loadError) => {
      if (!cancelled) {
        setStatsError(loadError instanceof Error ? loadError.message : "Unable to load artist details.");
      }
    }).finally(() => {
      if (!cancelled) setStatsLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [artistName, statsPage]);
  
    useEffect(() => {
    return player.subscribe(
      setPlaybackState,
    );
  }, []);


  async function toggleFollow() {
    if (
      currentUser?.account_type !==
      "registered"
    ) {
      onOpenAuth?.();
      return;
    }

    if (
      !profile
      || followBusy
    ) {
      return;
    }

    setFollowBusy(true);
    const previousProfile = profile;
    const wasFollowing = Boolean(profile.is_following);
    setProfile((current) => current ? {
      ...current,
      is_following: !wasFollowing,
      followers_count: Math.max(0, Number(current.followers_count || 0) + (wasFollowing ? -1 : 1)),
    } : current);

    try {
      const next = wasFollowing
        ? await unfollowArtist(profile.name, artistCacheOwner)
        : await followArtist(profile.name, artistCacheOwner);
      if (next) setProfile(next);
    } catch (actionError) {
      setProfile(previousProfile);
      setError(actionError instanceof Error ? actionError.message : "Unable to update artist follow.");
    } finally {
      setFollowBusy(false);
    }
  }


  function playTracks(
    tracks,
    startIndex = 0,
  ) {
    const queue = (
      Array.isArray(
        tracks,
      )
        ? tracks
        : []
    ).map(
      (track) => ({
        id:
          track.id,
        audioUrl:
          track.audio_url ??
          null,
        artworkUrl:
          resolveArtworkUrl(
            track.artwork_url,
          ),
        mimeType:
          track.mime_type ??
          null,
        fileSize:
          track.file_size ??
          null,
        mediaVersion:
          track.media_version ??
          null,
        artworkVersion:
          track.artwork_version ??
          null,
        durationSeconds:
          track.duration_seconds ??
          null,
        title:
          track.title ??
          "",
        artist:
          track.artist ??
          "",
        album:
          track.album ??
          "",

        genre:
          track.genre ??
          "",

        releaseYear:
          track.release_year ??
          track.releaseYear ??
          null,
      }),
    );

    if (!queue.length) {
      return;
    }

    void player.playTrackQueue(
      queue,
      startIndex,
    ).catch(
      () => {},
    );
  }


  function playArtistTrack(
    track,
  ) {
    if (!track?.id) {
      return;
    }

    const trackId =
      String(
        track.id,
      );

    if (
      currentTrackId ===
      trackId
    ) {
      void player
        .togglePlay()
        .catch(
          () => {},
        );

      return;
    }

    const index =
      songs.findIndex(
        (candidate) =>
          String(
            candidate.id,
          ) ===
          trackId,
      );

    playTracks(
      songs.length
        ? songs
        : [track],
      index >= 0
        ? index
        : 0,
    );
  }


  if (!online) {
    return (
      <div className="hs-profile-page hs-artist-profile-page">
        

        <OfflineNotice
          title="Go back online to see this artist"
          description="Artist profiles, follower stats, releases, and live catalog information sync from HyperSynced."
        />
      </div>
    );
  }


  if (loading) {
    return (
      <div className="hs-profile-page hs-artist-profile-page">
        <div className="hs-profile-skeleton" />
        <div className="hs-profile-skeleton" />
      </div>
    );
  }


  if (
    error
    && !profile
  ) {
    return (
      <div className="hs-profile-page hs-artist-profile-page">
        

        <section className="hs-locked-card">
          <Icon
            name="music"
            size={30}
          />

          <h2>
            Artist unavailable
          </h2>

          <p>
            {error}
          </p>
        </section>
      </div>
    );
  }


  if (!profile) {
    return null;
  }

  const songs =
    [...(profile.tracks ?? [])].sort((left, right) =>
      String(left?.title ?? "").localeCompare(
        String(right?.title ?? ""),
        undefined,
        { sensitivity: "base", numeric: true },
      ),
    );

  const popular =
    profile.popular_tracks ?? [];


  const releases =
    profile.new_releases ?? [];

  if (statsPage) {
    const pageTitles = {
      followers: "Followers",
      listeners: "Monthly listeners",
      plays: "Total plays",
      songs: "All songs",
    };
    const detailTracks = statsPage === "plays"
      ? [...songs].sort((left, right) =>
          Number(right.global_play_count || 0) - Number(left.global_play_count || 0)
          || String(left.title || "").localeCompare(String(right.title || ""), undefined, { sensitivity: "base", numeric: true }),
        )
      : songs;

    return (
      <div className="hs-profile-page hs-artist-profile-page hs-artist-stats-page">
        <section className="hs-profile-section">
          <header className="hs-section-header hs-artist-stats-page__header">
            <div>
              <span className="hs-eyebrow">{profile.name}</span>
              <h2>{pageTitles[statsPage]}</h2>
            </div>
            <button type="button" className="hs-secondary-button" onClick={() => setStatsPage(null)}>
              <Icon name="arrow-left" size={16} />
              Back to artist
            </button>
          </header>

          {statsPage === "followers" || statsPage === "listeners" ? (
            <>
              {statsLoading ? <div className="hs-empty-card">Loading {pageTitles[statsPage].toLowerCase()}…</div> : null}
              {statsError ? <div className="hs-empty-card">{statsError}</div> : null}
              {!statsLoading && !statsError && statsData ? (
                <>
                  <p className="hs-artist-stats-page__summary">
                    {statValue(statsData.total_count)} {statsPage === "followers" ? "total followers" : "monthly listeners in the last 28 days"}
                    {` · ${statValue(statsData.visible_count)} public profiles shown`}
                    {statsData.private_count > 0 ? ` · ${statValue(statsData.private_count)} additional accounts are not publicly listed` : ""}
                  </p>
                  {statsPage === "followers" ? (
                    statsData.followers?.length ? (
                      <div className="hs-artist-stat-list">
                        {statsData.followers.map((user) => (
                          <div className="hs-artist-stat-row" key={user.id}>
                            {user.avatar_url ? <img src={user.avatar_url} alt="" loading="lazy" /> : <span className="hs-artist-stat-row__avatar"><Icon name="user" size={18} /></span>}
                            <span className="hs-artist-stat-row__copy">
                              <strong>{user.display_name}</strong>
                              <small>@{user.username}</small>
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : <div className="hs-empty-card">No public followers to show yet.</div>
                  ) : (
                    statsData.listeners?.length ? (
                      <div className="hs-artist-stat-list">
                        {statsData.listeners.map((listener, index) => (
                          <div className="hs-artist-stat-row hs-artist-stat-row--listener" key={`${listener.id}-${listener.track_id}-${index}`}>
                            {listener.avatar_url ? <img src={listener.avatar_url} alt="" loading="lazy" /> : <span className="hs-artist-stat-row__avatar"><Icon name="user" size={18} /></span>}
                            <span className="hs-artist-stat-row__copy">
                              <strong>{listener.display_name}</strong>
                              <small>@{listener.username}</small>
                            </span>
                            <span className="hs-artist-stat-row__track">
                              <strong>{listener.track_title}</strong>
                              <small>{listener.track_album || profile.name} · {statValue(listener.play_count)} {Number(listener.play_count) === 1 ? "play" : "plays"}</small>
                            </span>
                            <time dateTime={listener.last_listened_at}>{new Date(listener.last_listened_at).toLocaleDateString()}</time>
                          </div>
                        ))}
                      </div>
                    ) : <div className="hs-empty-card">No public listening activity to show yet.</div>
                  )}
                </>
              ) : null}
            </>
          ) : (
            <>
              <p className="hs-artist-stats-page__summary">
                {statsPage === "plays" ? "All recorded plays across this artist’s published songs, including guest-account listening events." : `${songs.length} songs, sorted alphabetically from A to Z.`}
              </p>
              {detailTracks.length ? (
                <div className="hs-artist-stat-list hs-artist-stat-list--tracks hs-artist-detail-track-list">
                  {detailTracks.map((track, index) => {
                    const isCurrentTrack = currentTrackId !== null && String(track.id) === currentTrackId;
                    const playTrack = () => playArtistTrack(track);
                    return (
                      <div
                        key={String(track.id)}
                        role="button"
                        tabIndex={0}
                        {...trackActionMenu.getTriggerProps(track)}
                        className={[
                          "hs-search-track",
                          "hs-library-track-row",
                          "hs-artist-library-track-row",
                          "hs-artist-detail-track-row",
                          isCurrentTrack ? "is-current-track" : "",
                        ].filter(Boolean).join(" ")}
                        onClick={playTrack}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            playTrack();
                          }
                        }}
                      >
                        <span className="hs-search-track__rank">{String(index + 1).padStart(2, "0")}</span>
                        <span className="hs-search-track__art">
                          <TrackArtwork src={track.artwork_url} alt="" variant={1} />
                          <i aria-hidden="true"><Icon name="play" size={15} /></i>
                        </span>
                        <span className="hs-search-track__copy">
                          <strong>{track.title}</strong>
                          <small>{track.artist || profile.name}{track.album ? ` • ${track.album}` : " • Single"}</small>
                        </span>
                        <span className="hs-search-track__signals">
                          <em>{track.genre || "Unknown genre"}</em>
                          <small>{track.album || "Single"}{track.release_year ? ` • ${track.release_year}` : ""}</small>
                        </span>
                        <span className="hs-search-track__duration">
                          {statsPage === "plays" ? `${statValue(track.global_play_count)} plays` : formatTrackDuration(track.duration_seconds)}
                        </span>
                        <span className="hs-search-track__play">
                          <Icon name={isCurrentTrack && !playbackState?.paused ? "pause" : "play"} size={16} />
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : <div className="hs-empty-card">No songs have been published by this artist yet.</div>}
            </>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="hs-profile-page hs-artist-profile-page">

      <section className="hs-profile-hero hs-artist-hero">
        <div
          className="hs-profile-hero__ambient"
          aria-hidden="true"
        />
        <div className="hs-profile-hero__avatar hs-artist-hero__art">
          {artworkUrl ? (
            <SearchArtworkImage src={artworkUrl} alt="" loading="eager" fetchPriority="high" decoding="async" />
          ) : (
            <div className="hs-artist-artwork-placeholder">
              <Icon name="music" size={54} />
            </div>
          )}
        </div>
        <div className="hs-profile-hero__identity hs-artist-hero__copy">
          <span className="hs-eyebrow">
            ARTIST
          </span>

          <h1>
            {profile.name}
          </h1>

          <p>
            {profile.bio ||
              `${statValue(
                profile.monthly_listeners,
              )} monthly listeners`}
          </p>

          <div className="hs-artist-hero__actions">
            <button
              type="button"
              className="hs-primary-button"
              disabled={
                !songs.length
              }
              onClick={() => {
                playTracks(
                  songs,
                  0,
                );
              }}
            >
              <Icon
                name="play"
                size={17}
              />
              Play
            </button>

            <button
              type="button"
              className={
                profile.is_following
                  ? "hs-artist-follow is-following"
                  : "hs-artist-follow"
              }
              disabled={
                followBusy
              }
              onClick={() => {
                void toggleFollow();
              }}
            >
              {profile.is_following ? "Following" : "Follow"}
            </button>
          </div>
        </div>
      </section>


      <section className="hs-profile-stats hs-artist-stats">
        <button type="button" className="hs-profile-stat" onClick={() => setStatsPage("listeners")}>
          <Icon name="headphones" size={19} />
          <strong>{statValue(profile.monthly_listeners)}</strong>
          <span>Monthly listeners</span>
        </button>
        <button type="button" className="hs-profile-stat" onClick={() => setStatsPage("followers")}>
          <Icon name="people" size={19} />
          <strong>{statValue(profile.followers_count)}</strong>
          <span>Followers</span>
        </button>
        <button type="button" className="hs-profile-stat" onClick={() => setStatsPage("plays")}>
          <Icon name="play" size={19} />
          <strong>{statValue(profile.total_plays)}</strong>
          <span>Total plays</span>
        </button>
        <button type="button" className="hs-profile-stat" onClick={() => setStatsPage("songs")}>
          <Icon name="music" size={19} />
          <strong>{profile.track_count}</strong>
          <span>Songs</span>
        </button>
      </section>

      {error ? (
        <p className="auth-message">
          {error}
        </p>
      ) : null}

      <section className="hs-profile-section">
        <header className="hs-section-header">
          <div>
            <span className="hs-eyebrow">
              MOST PLAYED
            </span>
            <h2>
              Popular
            </h2>
          </div>
        </header>

        {popular.length ? (
          <div className="hs-artist-track-list">
            {popular.map(
              (
                track,
                index,
              ) => (
                <button
                  type="button"
                  key={track.id}
                  onClick={() => {
                    playArtistTrack(
                      track,
                    );
                  }}
                >
                  <span className="hs-artist-track-list__rank">
                    {index + 1}
                  </span>

                  <TrackArtwork
                    src={
                      track.artwork_url
                    }
                    alt={
                      track.title
                    }
                    variant={1}
                  />

                  <span className="hs-artist-track-list__copy">
                    <strong>
                      {track.title}
                    </strong>
                    <small>
                      {[
                        track.genre,
                        track.release_year,
                        track.album ||
                          profile.name,
                      ]
                        .filter(Boolean)
                        .join(" • ")}
                    </small>
                  </span>

                  <em>
                    {statValue(
                      track.global_play_count,
                    )}
                    {" "}
                    plays
                  </em>

                  <Icon
                    name="play"
                    size={16}
                  />
                </button>
              ),
            )}
          </div>
        ) : (
          <div className="hs-empty-card">
            <strong>
              No music yet
            </strong>
            <p>
              New uploads by this artist will appear here automatically.
            </p>
          </div>
        )}
      </section>

      <section className="hs-profile-section hs-artist-songs-section">
        <header className="hs-section-header">
          <div>
            <span className="hs-eyebrow">
              FULL CATALOG
            </span>
            <h2>
              Songs
            </h2>
          </div>

          <span className="hs-artist-song-count">
            {songs.length}
            {" "}
            {songs.length === 1
              ? "song"
              : "songs"}
          </span>
        </header>

        {songs.length ? (
          <div className="hs-search-track-list hs-artist-library-track-list">
            {songs.map(
              (
                track,
                index,
              ) => {
                const artwork =
                  resolveArtworkUrl(
                    track.artwork_url,
                  );

                const isCurrentTrack =
                  currentTrackId !== null
                  && String(
                    track.id,
                  ) ===
                    currentTrackId;

                const releaseYear =
                  track.release_year ??
                  null;

                const playTrack =
                  () => {
                    playArtistTrack(
                      track,
                    );
                  };

                return (
                  <div
                    key={
                      String(
                        track.id,
                      )
                    }
                    role="button"
                    tabIndex={0}
                    {...trackActionMenu.getTriggerProps(
                      track,
                    )}
                    className={[
                      "hs-search-track",
                      "hs-library-track-row",
                      "hs-artist-library-track-row",
                      isCurrentTrack
                        ? "is-current-track"
                        : "",
                    ]
                      .filter(
                        Boolean,
                      )
                      .join(
                        " ",
                      )}
                    onClick={
                      playTrack
                    }
                    onKeyDown={(
                      event,
                    ) => {
                      if (
                        event.key ===
                          "Enter"
                        || event.key ===
                          " "
                      ) {
                        event.preventDefault();
                        playTrack();
                      }
                    }}
                  >
                    <span className="hs-search-track__rank">
                      {String(
                        index + 1,
                      ).padStart(
                        2,
                        "0",
                      )}
                    </span>

                    <span className="hs-search-track__art">
                      {artwork ? (
                        <img
                          src={
                            artwork
                          }
                          alt=""
                        />
                      ) : (
                        <Icon
                          name="music"
                          size={20}
                        />
                      )}

                      <i aria-hidden="true">
                        <Icon
                          name="play"
                          size={15}
                        />
                      </i>
                    </span>

                    <span className="hs-search-track__copy">
                      <strong>
                        {track.title}
                      </strong>

                      <small>
                        {track.artist ||
                          profile.name}

                        {track.album
                          ? ` • ${track.album}`
                          : " • Single"}
                      </small>
                    </span>

                    <span className="hs-search-track__signals">
                      <em>
                        {track.genre ||
                          "Unknown genre"}
                      </em>

                      <small>
                        {track.album ||
                          "Single"}
                        {releaseYear
                          ? ` • ${releaseYear}`
                          : ""}
                        {" • "}
                        {statValue(
                          track.global_play_count,
                        )}
                        {" "}
                        plays
                      </small>
                    </span>

                    <span className="hs-search-track__duration">
                      {formatTrackDuration(
                        track.duration_seconds,
                      )}
                    </span>

                    <span className="hs-search-track__play">
                      <Icon
                        name={
                          isCurrentTrack
                          && !playbackState?.paused
                            ? "pause"
                            : "play"
                        }
                        size={16}
                      />
                    </span>
                  </div>
                );
              },
            )}
          </div>
        ) : (
          <div className="hs-empty-card">
            <strong>
              No songs yet
            </strong>
            <p>
              Uploaded songs for this artist will appear here automatically.
            </p>
          </div>
        )}
      </section>


      <section className="hs-profile-section">
        <header className="hs-section-header">
          <div>
            <span className="hs-eyebrow">
              FRESH FROM THE CATALOG
            </span>
            <h2>
              New Releases
            </h2>
          </div>
        </header>

        {releases.length ? (
          <div className="hs-recent-grid">
            {releases.map(
              (
                track,
                index,
              ) => (
                <button
                  type="button"
                  className="hs-recent-card"
                  key={track.id}
                  onClick={() => {
                    playArtistTrack(
                      track,
                    );
                  }}
                >
                  <div className="hs-recent-card__art">
                    <TrackArtwork
                      src={
                        track.artwork_url
                      }
                      alt={
                        track.title
                      }
                      variant={1}
                    />
                    <span className="hs-play-overlay">
                      <Icon
                        name="play"
                        size={20}
                      />
                    </span>
                  </div>

                  <strong>
                    {track.title}
                  </strong>
                  <span>
                    {[
                      track.genre,
                      track.release_year,
                      track.album ||
                        "Single",
                    ]
                      .filter(Boolean)
                      .join(" • ")}
                  </span>
                </button>
              ),
            )}
          </div>
        ) : null}
      </section>

      <section className="hs-profile-section">
        <header className="hs-section-header">
          <div>
            <span className="hs-eyebrow">
              DISCOGRAPHY
            </span>
            <h2>
              Albums & Singles
            </h2>
          </div>
        </header>

        <div className="hs-artist-albums">
          {(profile.albums ?? []).map(
            (album) => (
              <button
                type="button"
                className="hs-artist-release-card"
                key={album.title}
                onClick={() => onOpenRelease?.(`${album.title} ${profile.name}`)}
                aria-label={`Search ${album.track_count === 1 ? "single" : "album"} ${album.title} by ${profile.name}`}
              >
                <div className="hs-artist-albums__art">
                  {resolveArtworkUrl(
                    album.artwork_url,
                  ) ? (
                    <img
                      src={
                        resolveArtworkUrl(
                          album.artwork_url,
                        )
                      }
                      alt=""
                    />
                  ) : (
                    <Icon
                      name="disc"
                      size={30}
                    />
                  )}
                </div>

                <strong>
                  {album.title}
                </strong>

                <span>
                  {album.track_count === 1 ? "Single" : `${album.track_count} songs`}
                </span>
              </button>
            ),
          )}
        </div>
      </section>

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
    </div>
  );
}
