import { useEffect, useRef, useState } from "react";
import Icon from "../ui/Icon.jsx";
import { getSearchArtwork, refreshSearchArtwork } from "../../searchArtworkCache.js";

const MAX_IMAGE_RETRIES = 3;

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

    const useDirectFallback = () => {
      if (active) setImageState({ src, cachedSrc: "", failed: false, direct: true });
    };
    void getSearchArtwork(src).then((cached) => {
      if (!active) return;
      if (cached?.blob) {
        showBlob(cached.blob);
        if (cached.stale) {
          void refreshSearchArtwork(src).then((blob) => {
            if (blob) showBlob(blob);
          });
        }
        return;
      }
      return refreshSearchArtwork(src).then((blob) => {
        if (blob) showBlob(blob);
        else useDirectFallback();
      });
    }).catch(useDirectFallback);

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
      setImageState((current) => current.src === src ? { ...current, failed: true } : current);
      return;
    }

    retryCount.current += 1;
    const attempt = retryCount.current;
    void refreshSearchArtwork(src).then((blob) => {
      if (blob && src) {
        const nextUrl = URL.createObjectURL(blob);
        if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
        objectUrl.current = nextUrl;
        setImageState({ src, cachedSrc: nextUrl, failed: false, direct: false });
        return;
      }

      // Retry the original URL after a short backoff for transient CDN/API
      // failures. Remounting the image forces the browser to issue a new request.
      retryTimer.current = window.setTimeout(() => {
        setRetryKey((value) => value + 1);
      }, Math.min(350 * (2 ** (attempt - 1)), 2400));
    }).catch(() => {
      retryTimer.current = window.setTimeout(() => {
        setRetryKey((value) => value + 1);
      }, Math.min(350 * (2 ** (attempt - 1)), 2400));
    });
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
