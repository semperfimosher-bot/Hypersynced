import { useEffect, useRef, useState } from "react";
import Icon from "../ui/Icon.jsx";
import { useSharedArtworkImage } from "../../useSharedArtworkImage.js";

const MAX_IMAGE_RETRIES = 2;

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
  const [retryKey, setRetryKey] = useState(0);
  const retryCount = useRef(0);
  const retryTimer = useRef(null);

  useEffect(() => {
    retryCount.current = 0;
    setForceDirect(false);
    setFailed(false);
    setRetryKey(0);
    if (retryTimer.current) window.clearTimeout(retryTimer.current);
    retryTimer.current = null;
    return () => {
      if (retryTimer.current) window.clearTimeout(retryTimer.current);
      retryTimer.current = null;
    };
  }, [src]);

  const sharedReady = shared.source === (src || "");
  const imageSrc = sharedReady
    ? (forceDirect || shared.direct ? src : shared.url)
    : "";

  const handleImageError = (event) => {
    onError?.(event);
    if (!forceDirect && !shared.direct) {
      setForceDirect(true);
      setFailed(false);
      return;
    }
    if (!src || retryCount.current >= MAX_IMAGE_RETRIES) {
      setFailed(true);
      return;
    }
    retryCount.current += 1;
    const attempt = retryCount.current;
    setFailed(true);
    retryTimer.current = window.setTimeout(() => {
      setFailed(false);
      setForceDirect(true);
      setRetryKey((value) => value + 1);
    }, Math.min(500 * (2 ** (attempt - 1)), 1500));
  };

  if (!src || failed || !imageSrc) {
    return <span className={className} aria-hidden="true">{fallback}</span>;
  }

  return (
    <img
      key={`${src}:${retryKey}:${imageSrc}`}
      src={imageSrc}
      alt={alt}
      className={className}
      loading={loading}
      decoding={decoding}
      fetchPriority={fetchPriority}
      onError={handleImageError}
      {...props}
    />
  );
}
