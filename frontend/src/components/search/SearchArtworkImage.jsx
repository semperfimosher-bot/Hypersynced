import Icon from "../ui/Icon.jsx";
import { resetArtworkRetry } from "../../artworkRetry.js";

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

  return (
    <>
      <img
        src={src}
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
          image.style.display = "";
          if (image.nextElementSibling) image.nextElementSibling.style.display = "none";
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
