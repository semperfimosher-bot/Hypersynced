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
  // Native image loading starts immediately and does not require CORS-readable
  // bytes. The service worker handles stable same-origin artwork caching.
  const imageSrc = src || "";
  if (!imageSrc) return <span className={className} aria-hidden="true">{fallback}</span>;
  return (
    <>
      <img
        src={imageSrc}
        alt={alt}
        className={className}
        loading={loading}
        decoding={decoding}
        fetchPriority={fetchPriority}
        onLoad={(event) => { resetArtworkRetry(event.currentTarget); }}
        onError={(event) => {
          if (retryTransientArtwork(event, src)) return;
          event.currentTarget.style.display = "none";
          if (event.currentTarget.nextElementSibling) event.currentTarget.nextElementSibling.style.display = "inline-flex";
        }}
        {...props}
      />
      <span className={className} aria-hidden="true" style={{ display: "none" }}>{fallback}</span>
    </>
  );
}