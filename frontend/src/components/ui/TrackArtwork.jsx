import { useId } from "react";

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
  const instanceId = useId().replace(/:/g, "");
  return (
    <div
      className={
        `cover-placeholder ` +
        `cover-placeholder--${variant}`
      }
      role="img"
      aria-label={label}
    >
      <svg
        viewBox="0 0 100 100"
        aria-hidden="true"
        preserveAspectRatio="xMidYMid slice"
      >
        <defs>
          <linearGradient id={`hex-bg-${instanceId}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#061b4b" />
            <stop offset=".52" stopColor="#03123a" />
            <stop offset="1" stopColor="#02091e" />
          </linearGradient>
          <radialGradient id={`hex-light-${instanceId}`} cx="50%" cy="52%" r="68%">
            <stop offset="0" stopColor="#087bff" stopOpacity=".34" />
            <stop offset=".62" stopColor="#063a9d" stopOpacity=".12" />
            <stop offset="1" stopColor="#02091e" stopOpacity="0" />
          </radialGradient>
          <pattern id={`hex-grid-${instanceId}`} width="52" height="60" patternUnits="userSpaceOnUse">
            <path
              d="M26 0 52 15 52 45 26 60 0 45 0 15Z M52 45 78 60 78 90 52 105 26 90 26 60Z"
              fill="none"
              stroke="#087de9"
              strokeWidth="1.1"
              strokeOpacity=".62"
            />
          </pattern>
          <linearGradient id={`hex-fade-${instanceId}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#02091e" stopOpacity=".5" />
            <stop offset=".48" stopColor="#02091e" stopOpacity="0" />
            <stop offset="1" stopColor="#02091e" stopOpacity=".68" />
          </linearGradient>
        </defs>
        <rect width="100" height="100" fill={`url(#hex-bg-${instanceId})`} />
        <rect width="100" height="100" fill={`url(#hex-light-${instanceId})`} />
        <rect
          className="cover-placeholder__hex-grid"
          x="-4" y="-8" width="108" height="116"
          fill={`url(#hex-grid-${instanceId})`}
        />
        <rect width="100" height="100" fill={`url(#hex-fade-${instanceId})`} />
      </svg>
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
