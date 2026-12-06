import { retryTransientArtwork } from "./artworkRetry.js";
import { getSearchArtwork } from "./searchArtworkCache.js";

export async function restoreSearchArtwork(image, source) {
  if (image.dataset.cachedFallback === source) {
    image.style.display = "none";
    if (image.nextElementSibling) image.nextElementSibling.style.display = "inline-flex";
    return;
  }
  if (retryTransientArtwork({ currentTarget: image }, source)) return;

  image.style.visibility = "hidden";
  try {
    const cached = await getSearchArtwork(source);
    if (cached?.blob?.size) {
      if (image.dataset.cachedFallbackUrl) URL.revokeObjectURL(image.dataset.cachedFallbackUrl);
      const objectUrl = URL.createObjectURL(cached.blob);
      image.dataset.cachedFallback = source;
      image.dataset.cachedFallbackUrl = objectUrl;
      image.src = objectUrl;
      return;
    }
  } catch {
    // A missing cache must not interfere with normal fallback rendering.
  }

  image.style.display = "none";
  if (image.nextElementSibling) image.nextElementSibling.style.display = "inline-flex";
}
