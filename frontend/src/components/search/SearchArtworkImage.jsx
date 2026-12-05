import { useEffect, useState } from "react";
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
  // Keep the native request as the first path: it works for cross-origin
  // images even when storage does not grant JavaScript CORS access. If it
  // fails, fall back to the bytes already warmed into CacheStorage.
  const [cachedFallback, setCachedFallback] = useState({
    source: "",
    url: "",
    failed: false,
    loading: false,
  });

  useEffect(() => {
    return () => {
      if (cachedFallback.url && cachedFallback.url.startsWith("blob:")) {
        URL.revokeObjectURL(cachedFallback.url);
      }
    };
  }, [cachedFallback.url]);

  useEffect(() => {
    setCachedFallback((current) => (
      current.source === src
        ? current
        : { source: "", url: "", failed: false, loading: false }
    ));
  }, [src]);

  if (!src) return <span className={className} aria-hidden="true">{fallback}</span>;

  const isFallbackSource = cachedFallback.source === src;
  const imageSrc = isFallbackSource && cachedFallback.url
    ? cachedFallback.url
    : src;
  const showFallback = isFallbackSource && cachedFallback.failed;
  const hideWhileCheckingCache = isFallbackSource && cachedFallback.loading && !cachedFallback.url;

  async function handleImageError(event) {
    if (!isFallbackSource && retryTransientArtwork(event, src)) return;
    event.currentTarget.style.visibility = "hidden";
    setCachedFallback({ source: src, url: "", failed: false, loading: true });
    try {
      const { getSearchArtwork } = await import("../../searchArtworkCache.js");
      const cached = await getSearchArtwork(src);
      if (cached?.blob?.size) {
        const objectUrl = URL.createObjectURL(cached.blob);
        setCachedFallback({ source: src, url: objectUrl, failed: false, loading: false });
        return;
      }
    } catch {
      // CacheStorage is an enhancement; a missing cache must show the normal fallback.
    }
    setCachedFallback({ source: src, url: "", failed: true, loading: false });
  }

  return (
    <>
      <img
        src={imageSrc}
        alt={alt}
        className={className}
        loading={loading}
        decoding={decoding}
        fetchPriority={fetchPriority}
        style={hideWhileCheckingCache || showFallback ? { visibility: "hidden" } : undefined}
        onLoad={(event) => {
          event.currentTarget.style.visibility = "visible";
          resetArtworkRetry(event.currentTarget);
        }}
        onError={handleImageError}
        {...props}
      />
      <span
        className={className}
        aria-hidden="true"
        style={{ display: showFallback ? "inline-flex" : "none" }}
      >
        {fallback}
      </span>
    </>
  );
}
