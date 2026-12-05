import { useEffect, useState } from "react";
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
  const [forceDirect, setForceDirect] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setForceDirect(false);
    setFailed(false);
  }, [src]);

  const sharedReady = shared.source === (src || "");
  const imageSrc = sharedReady
    ? (forceDirect || shared.direct ? src : shared.url)
    : "";

  const handleImageError = (event) => {
    onError?.(event);
    if (!forceDirect && !shared.direct) {
      setForceDirect(true);
      return;
    }
    if (retryTransientArtwork(event, src)) return;
    setFailed(true);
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