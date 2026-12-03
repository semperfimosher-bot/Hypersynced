import { useEffect, useRef, useState } from "react";
import Icon from "../ui/Icon.jsx";
import { getSearchArtwork } from "../../searchArtworkCache.js";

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
  const [imageState, setImageState] = useState({
    src: "",
    cachedSrc: "",
    failed: false,
    direct: false,
  });
  const [retryKey, setRetryKey] = useState(0);
  const retryCount = useRef(0);
  const retryTimer = useRef(null);
  const objectUrl = useRef("");

  useEffect(() => {
    let active = true;
    retryCount.current = 0;
    setRetryKey(0);
    if (retryTimer.current) window.clearTimeout(retryTimer.current);
    retryTimer.current = null;
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    objectUrl.current = "";
    setImageState({ src: src || "", cachedSrc: "", failed: false, direct: false });

    if (!src) return () => { active = false; };

    const showBlob = (blob) => {
      if (!active || !blob) return;
      const nextUrl = URL.createObjectURL(blob);
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
      objectUrl.current = nextUrl;
      setImageState({ src, cachedSrc: nextUrl, failed: false, direct: false });
    };

    // CacheStorage hits are local and immediate. On a miss, do not issue a
    // separate fetch: the native img request can follow signed B2 redirects
    // without requiring cross-origin fetch/CORS permission.
    void getSearchArtwork(src).then((cached) => {
      if (!active) return;
      if (cached?.blob) showBlob(cached.blob);
      else setImageState({ src, cachedSrc: "", failed: false, direct: true });
    }).catch(() => {
      if (active) setImageState({ src, cachedSrc: "", failed: false, direct: true });
    });

    return () => {
      active = false;
      if (retryTimer.current) window.clearTimeout(retryTimer.current);
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
      retryTimer.current = null;
      objectUrl.current = "";
    };
  }, [src]);

  const handleImageError = (event) => {
    onError?.(event);
    if (!src || retryCount.current >= MAX_IMAGE_RETRIES) {
      setImageState((current) => current.src === src
        ? { ...current, failed: true, direct: false }
        : current);
      return;
    }

    retryCount.current += 1;
    const attempt = retryCount.current;
    setImageState((current) => current.src === src
      ? { ...current, failed: true, direct: false }
      : current);
    retryTimer.current = window.setTimeout(() => {
      setImageState((current) => current.src === src
        ? { ...current, failed: false, direct: true }
        : current);
      setRetryKey((value) => value + 1);
    }, Math.min(500 * (2 ** (attempt - 1)), 1500));
  };

  const currentState = imageState.src === (src || "")
    ? imageState
    : { src: src || "", cachedSrc: "", failed: false, direct: false };

  if (!src || currentState.failed || (!currentState.cachedSrc && !currentState.direct)) {
    return <span className={className} aria-hidden="true">{fallback}</span>;
  }

  return (
    <img
      key={`${src}:${retryKey}:${currentState.cachedSrc}`}
      src={currentState.cachedSrc || (currentState.direct ? src : undefined)}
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
