import Icon from "../ui/Icon.jsx";
import { resetArtworkRetry, retryTransientArtwork } from "../../artworkRetry.js";

export default function SearchArtworkImage({
  src,
  alt = "",
  className,
  loading = "lazy",
  decoding = "async",
  fetchPriority = "auto",
  fallback = <Icon name="disc" size={20} />,
  ...props
}) {
  if (!src) return <span className={className} aria-hidden="true">{fallback}</span>;

  async function handleImageError(event) {
    const image = event.currentTarget;
    if (image.dataset.cachedFallback === src) {
      image.style.display = "none";
      if (image.nextElementSibling) image.nextElementSibling.style.display = "inline-flex";
      return;
    }
    if (retryTransientArtwork(event, src)) return;

    image.style.visibility = "hidden";
    try {
      // Load the CacheStorage reader only after the native request fails, so
      // the normal Search/Home startup bundle stays small.
      const { getSearchArtwork } = await import("../../searchArtworkCache.js");
      const cached = await getSearchArtwork(src);
      if (cached?.blob?.size) {
        image.dataset.cachedFallback = src;
        image.src = URL.createObjectURL(cached.blob);
        return;
      }
    } catch {
      // CacheStorage is optional; a missing entry must not break the page.
    }

    image.style.display = "none";
    if (image.nextElementSibling) image.nextElementSibling.style.display = "inline-flex";
  }

  return (
    <>
      <img
        src={src || undefined}
        alt={alt}
        className={className}
        loading={loading}
        decoding={decoding}
        fetchPriority={fetchPriority}
        onLoad={(event) => {
          const image = event.currentTarget;
          if (image.src.startsWith("blob:")) URL.revokeObjectURL(image.src);
          delete image.dataset.cachedFallback;
          image.style.visibility = "visible";
          image.style.display = "";
          if (image.nextElementSibling) image.nextElementSibling.style.display = "none";
          resetArtworkRetry(image);
        }}
        onError={handleImageError}
        {...props}
      />
      <span className={className} aria-hidden="true" style={{ display: "none" }}>
        {fallback}
      </span>
    </>
  );
}
