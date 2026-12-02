import { useEffect, useState } from "react";
import {
  resolveArtworkUrl,
} from "../../artworkUrl.js";

import {
  resetArtworkRetry,
  retryTransientArtwork,
} from "../../artworkRetry.js";

import Icon from "./Icon.jsx";


function artworkSources({
  tracks,
  artworkUrls,
  artworkUrl,
}) {
  const fromTracks =
    Array.isArray(
      tracks,
    )
      ? tracks
          .slice(
            0,
            4,
          )
          .map(
            (track) =>
              track?.artwork_url ??
              track?.artworkUrl ??
              null,
          )
      : [];

  const fromUrls =
    Array.isArray(
      artworkUrls,
    )
      ? artworkUrls.slice(
          0,
          4,
        )
      : [];

  const raw =
    fromTracks.length > 0
      ? fromTracks
      : fromUrls.length > 0
        ? fromUrls
        : artworkUrl
          ? [
              artworkUrl,
            ]
          : [];

  return raw.map(
    (source) =>
      source
        ? resolveArtworkUrl(
            source,
          )
        : null,
  );
}


export default function PlaylistArtwork({
  tracks = null,
  artworkUrls = null,
  artworkUrl = null,
  className = "",
  fallbackSize = 24,
  loading = "eager",
  fetchPriority = "high",
}) {
  const sources =
    artworkSources({
      tracks,
      artworkUrls,
      artworkUrl,
    });

  const [refreshKey, setRefreshKey] = useState(0);
  const sourceSignature = sources.join("|");
  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.serviceWorker) return undefined;
    const onMessage = (event) => {
      if (event.data?.type !== "HYPERSYNC_ARTWORK_REFRESHED" || !event.data.url) return;
      try {
        const updated = new URL(event.data.url, window.location.href).href;
        if (sources.some((source) => source && new URL(source, window.location.href).href === updated)) setRefreshKey((current) => current + 1);
      } catch {}
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, [sourceSignature]);

  const visibleCount =
    Math.min(
      Math.max(
        sources.length,
        1,
      ),
      4,
    );

  const rootClassName = [
    "playlist-artwork-collage",
    `playlist-artwork-collage--${visibleCount}`,
    className,
  ]
    .filter(
      Boolean,
    )
    .join(
      " ",
    );

  if (
    sources.length ===
    0
  ) {
    return (
      <span
        className={
          rootClassName
        }
      >
        <span className="playlist-artwork-collage__tile playlist-artwork-collage__fallback">
          <Icon
            name="playlist"
            size={
              fallbackSize
            }
          />
        </span>
      </span>
    );
  }

  return (
    <span
      className={
        rootClassName
      }
      aria-hidden="true"
    >
      {sources.map(
        (
          source,
          index,
        ) => (
          <span
            key={`${index}-${refreshKey}`}
            className="playlist-artwork-collage__tile"
          >
            {source ? (
              <>
                <img
                  src={source}
                  alt=""
                  loading={loading}
                  decoding="async"
                  fetchPriority={fetchPriority}
                  onLoad={(event) => {
                    resetArtworkRetry(
                      event.currentTarget,
                    );
                  }}
                  onError={(event) => {
                    if (
                      retryTransientArtwork(
                        event,
                        source,
                      )
                    ) {
                      return;
                    }

                    event.currentTarget.style.display = "none";

                    const fallback =
                      event.currentTarget.nextElementSibling;

                    if (fallback) {
                      fallback.style.display = "grid";
                    }
                  }}
                />
                <span
                  className="playlist-artwork-collage__fallback"
                  style={{
                    display: "none",
                  }}
                >
                  <Icon
                    name="music"
                    size={Math.max(
                      14,
                      Math.round(
                        fallbackSize * 0.65,
                      ),
                    )}
                  />
                </span>
              </>
            ) : (
              <span className="playlist-artwork-collage__fallback">
                <Icon
                  name="music"
                  size={
                    Math.max(
                      14,
                      Math.round(
                        fallbackSize *
                        0.65,
                      ),
                    )
                  }
                />
              </span>
            )}
          </span>
        ),
      )}
    </span>
  );
}
