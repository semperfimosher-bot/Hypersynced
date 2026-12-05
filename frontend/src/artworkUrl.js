import {
  API_BASE,
} from "./api/client.js";


export const OFFLINE_ARTWORK_ROUTE_PREFIX =
  "/__hypersync/artwork/";


export function resolveArtworkUrl(
  src,
) {
  if (src && typeof src === "object") {
    const trackId = src.id;
    const image = src.artwork_url
      ?? src.artworkUrl
      ?? src.cover_url
      ?? src.album_artwork_url
      ?? src.artist_artwork_url
      ?? src.artist_image_url
      ?? src.image_url
      ?? src.avatar_url
      ?? null;

    // Cached history can outlive an old signed B2 URL. A track ID lets us
    // rebuild the stable API route even before the next profile refresh.
    const isTrackRecord = Boolean(
      src.duration_seconds !== undefined ||
      src.audio_url !== undefined ||
      src.mime_type !== undefined ||
      src.file_size !== undefined ||
      src.media_version !== undefined ||
      src.artwork_version !== undefined ||
      src.play_count !== undefined ||
      src.last_played_at !== undefined
    );
    if (trackId && isTrackRecord && typeof src.title === "string") {
      const normalizedId = encodeURIComponent(String(trackId));
      const artworkVersion = src.artwork_version ?? src.artworkVersion ?? null;
      // Once this page is controlled by the service worker, use its offline-first
      // artwork route. It checks the downloaded IndexedDB copy before the API.
      if (globalThis.navigator?.serviceWorker?.controller) {
        const version = artworkVersion ? "?v=" + encodeURIComponent(String(artworkVersion)) : "";
        return OFFLINE_ARTWORK_ROUTE_PREFIX + normalizedId + version;
      }
      const apiRoot = API_BASE.replace(/\\/+$/, "");
      const apiPrefix = apiRoot.endsWith("/api") ? apiRoot : apiRoot + "/api";
      return apiPrefix + "/catalog/tracks/" + normalizedId + "/artwork";
    }
    src = image;
  }

  if (typeof src !== "string" || !src.trim()) {
    return null;
  }

  src = src.trim();

  /*
   * Only tracks that were explicitly downloaded
   * receive this route. Normal online artwork keeps
   * using the exact same URL behavior as main, so a
   * first visit does not depend on service-worker
   * activation timing.
   */
  if (
    src.startsWith(
      OFFLINE_ARTWORK_ROUTE_PREFIX,
    ) ||
    src.startsWith("blob:") ||
    src.startsWith("data:") ||
    src.startsWith("http://") ||
    src.startsWith("https://")
  ) {
    return src;
  }

  if (
    src.startsWith("/api/")
  ) {
    return (
      API_BASE.replace(
        /\/+$/,
        "",
      ) +
      src.slice(4)
    );
  }

  if (
    API_BASE.startsWith(
      "http",
    )
  ) {
    const apiOrigin =
      new URL(
        API_BASE,
      ).origin;

    return (
      apiOrigin +
      (
        src.startsWith("/")
          ? src
          : "/" + src
      )
    );
  }

  return src;
}
