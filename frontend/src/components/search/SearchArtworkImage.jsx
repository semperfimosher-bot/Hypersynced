import { useEffect, useState } from "react";
import Icon from "../ui/Icon.jsx";
import { resetArtworkRetry } from "../../artworkRetry.js";
import { getSearchArtwork } from "../../searchArtworkCache.js";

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
  const [renderSrc, setRenderSrc] = useState(src);

  useEffect(() => {
    let cancelled = false;
    let cachedObjectUrl = null;
    setRenderSrc(src);
    if (!src) return undefined;

    // Check the origin-wide CacheStorage artwork cache in parallel with the
    // normal browser image request. When a guest or signed-in visitor has
    // already seen this artwork, swap to the local blob as soon as it is read.
    void getSearchArtwork(src).then((cached) => {
      if (cancelled || !cached?.blob?.size || typeof URL?.createObjectURL !== "function") return;
      cachedObjectUrl = URL.createObjectURL(cached.blob);
      setRenderSrc(cachedObjectUrl);
    }).catch(() => {});

    return () => {
      cancelled = true;
      if (cachedObjectUrl) URL.revokeObjectURL(cachedObjectUrl);
    };
  }, [src]);

  if (!src) return <span className={className} aria-hidden="true">{fallback}</span>;

  return (
    <>
      <img
        src={renderSrc || src}
        alt={alt}
        className={className}
        loading={loading}
        decoding={decoding}
        fetchPriority={fetchPriority}
        onLoad={(event) => {
          const image = event.currentTarget;
          if (image.dataset.cachedFallbackUrl) URL.revokeObjectURL(image.dataset.cachedFallbackUrl);
          delete image.dataset.cachedFallback;
          delete image.dataset.cachedFallbackUrl;
          image.style.visibility = "visible";
          resetArtworkRetry(image);
        }}
        onError={(event) => {
          const image = event.currentTarget;
          void import("../../searchArtworkFallback.js")
            .then(({ restoreSearchArtwork }) => restoreSearchArtwork(image, src))
            .catch(() => {
              image.style.display = "none";
              if (image.nextElementSibling) image.nextElementSibling.style.display = "inline-flex";
            });
        }}
        {...props}
      />
      <span className={className} aria-hidden="true" style={{ display: "none" }}>
        {fallback}
      </span>
    </>
  );
}
