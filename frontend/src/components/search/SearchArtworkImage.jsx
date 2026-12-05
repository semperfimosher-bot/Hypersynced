import Icon from "../ui/Icon.jsx";
import { useSharedArtworkImage } from "../../useSharedArtworkImage.js";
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
  const shared = useSharedArtworkImage(src);
  const imageSrc = shared.source === (src || "")
    ? (shared.direct ? src : shared.url)
    : "";
  if (!src || !imageSrc) return <span className={className} aria-hidden="true">{fallback}</span>;
  return (
    <>
      <img
        src={imageSrc}
        alt={alt}
        className={className}
        loading={loading}
        decoding={decoding}
        fetchPriority={fetchPriority}
        onLoad={(event) => { delete event.currentTarget.dataset.sharedFallback; resetArtworkRetry(event.currentTarget); }}
        onError={(event) => {
          if (!shared.direct && !event.currentTarget.dataset.sharedFallback) {
            event.currentTarget.dataset.sharedFallback = "true";
            event.currentTarget.src = src;
            return;
          }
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