import {
  resolveArtworkUrl,
} from "../../artworkUrl.js";

import {
  resetArtworkRetry,
  retryTransientArtwork,
} from "../../artworkRetry.js";

function CoverPlaceholder({
  variant = 1,
  label = "Awaiting catalog",
}) {
  return (
    <div
      className={
        `cover-placeholder ` +
        `cover-placeholder--${variant}`
      }
      role="img"
      aria-label={label}
    >
      <span className="cover-placeholder__loading" aria-hidden="true">
        <span />
        <span />
        <span />
      </span>
    </div>
  );
}

function TrackArtwork({
  src,
  alt,
  variant = 1,
  priority = false,
  trackId = null,
  artworkVersion = null,
  artworkSourceUrl = null,
  artworkSourceExpiresAt = null,
}) {
  const artworkSource = trackId
    ? {
        id: trackId,
        title: alt || "Track",
        duration_seconds: 1,
        artwork_url: src,
        artwork_version: artworkVersion,
        artwork_source_url: artworkSourceUrl,
        artwork_source_expires_at: artworkSourceExpiresAt,
      }
    : src;
  const artworkUrl = resolveArtworkUrl(artworkSource);
  // Let the browser request artwork immediately. A JavaScript fetch/cache
  // round-trip here delays every image and can fail where native <img> works
  // (notably cross-origin object storage). The service worker owns offline
  // caching for stable track-ID routes.
  const imageSrc = artworkUrl;

  if (!artworkUrl) {
    return <CoverPlaceholder variant={variant} label={alt || "No track artwork"} />;
  }

  return (
    <div className="track-artwork-shell">
      {imageSrc ? <img
        key={imageSrc}
        className="track-artwork"
        src={imageSrc}
        alt={alt || "Track artwork"}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "auto"}
        decoding="async"
        onLoad={(event) => { resetArtworkRetry(event.currentTarget); }}
        onError={(event) => {
          if (retryTransientArtwork(event, artworkUrl)) return;
          event.currentTarget.style.display = "none";
          const fallback = event.currentTarget.nextElementSibling;
          if (fallback) fallback.style.display = "grid";
        }}
      /> : null}
      <CoverPlaceholder variant={variant} label={alt || "No track artwork"} />
    </div>
  );
}

export {
  CoverPlaceholder,
  TrackArtwork,
};

export default TrackArtwork
