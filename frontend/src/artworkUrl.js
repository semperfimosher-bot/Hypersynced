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
      const id = encodeURIComponent(String(trackId));
      const version = src.artwork_version ?? src.artworkVersion ?? null;
      const stableRoute = OFFLINE_ARTWORK_ROUTE_PREFIX + id + (version ? "?v=" + encodeURIComponent(String(version)) : "");
      const deliveryUrl = typeof src.artwork_source_url === "string" ? src.artwork_source_url : "";
      const expirySeconds = Number(src.artwork_source_expires_at);
      const hasExpiry = Number.isFinite(expirySeconds) && expirySeconds > 0;
      const sourceFresh = Boolean(deliveryUrl) && (!hasExpiry || expirySeconds * 1000 > Date.now() + 10_000);
      const directImage = typeof image === "string" && /^https?:\/\//i.test(image);
      const signedImage = directImage && /(?:x-amz-signature|awsaccesskeyid|signature=|key-pair-id=)/i.test(image);
      const controller = globalThis.navigator?.serviceWorker?.controller;
      if (controller) {
        if (sourceFresh && version && typeof controller.postMessage === "function") {
          controller.postMessage({
            type: "HYPERSYNC_ARTWORK_SOURCES",
            sources: [{ trackId: String(trackId), artworkVersion: String(version), url: deliveryUrl, expiresAt: hasExpiry ? expirySeconds * 1000 : Date.now() + 60_000 }],
          });
        }
        if (directImage && !signedImage && !sourceFresh) return image;
        return stableRoute;
      }
      if (sourceFresh) return deliveryUrl;
      if (directImage && !signedImage) return image;
      return API_BASE.replace(/\\/+$/, "").replace(/\\/api$/, "") + "/api/catalog/tracks/" + id + "/artwork";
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
