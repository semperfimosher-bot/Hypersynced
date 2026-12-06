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
    if (trackId && (src.duration_seconds !== undefined || src.artwork_version !== undefined)) {
      const id = trackId;
      const version = src.artwork_version ?? src.artworkVersion;
      const stable = OFFLINE_ARTWORK_ROUTE_PREFIX + id + (version ? "?v=" + version : "");
      const source = src.artwork_source_url;
      const expiry = src.artwork_source_expires_at;
      const fresh = source && expiry > Date.now() / 1000 + 10;
      const controller = globalThis.navigator?.serviceWorker?.controller;
      if (controller && fresh && version) return stable + "&src=" + encodeURIComponent(source) + "&exp=" + expiry;
      if (controller) return stable;

      // Uncontrolled first-visit/guest tabs must not pin a 15-minute B2 URL.
      // Use the stable catalog endpoint until the service worker controls the page.
      const apiRoute = API_BASE.replace(/\/api\/?$/, "") + "/api/catalog/tracks/" + id + "/artwork";
      return version ? apiRoute + "?v=" + encodeURIComponent(version) : apiRoute;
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
