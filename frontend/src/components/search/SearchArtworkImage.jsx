import { useState } from "react";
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
  onError,
  ...props
}) {
  const shared = useSharedArtworkImage(src);
  const [fallbackState, setFallbackState] = useState({ source: "", direct: false, failed: false });
  const current = fallbackState.source === (src || "");
  const forceDirect = current && fallbackState.direct;
  const failed = current && fallbackState.failed;
  const sharedReady = shared.source === (src || "");
  const imageSrc = sharedReady ? (forceDirect || shared.direct ? src : shared.url) : "";

  const handleImageError = (event) => {
    onError?.(event);
    if (!forceDirect && !shared.direct) {
      setFallbackState({ source: src, direct: true, failed: false });
      return;
    }
    if (retryTransientArtwork(event, src)) return;
    setFallbackState({ source: src, direct: true, failed: true });
  };
  if (!src || failed || !imageSrc) {
    return <span className={className} aria-hidden="true">{fallback}</span>;
  }

  return (
    <img
      src={imageSrc}
      alt={alt}
      className={className}
      loading={loading}
      decoding={decoding}
      fetchPriority={fetchPriority}
      onLoad={(event) => resetArtworkRetry(event.currentTarget)}
      onError={handleImageError}
      {...props}
    />
  );
}