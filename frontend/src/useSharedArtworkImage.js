import { useEffect, useState } from "react";

export function useSharedArtworkImage(source) {
  const [state, setState] = useState({ source: "", url: "", direct: false });

  useEffect(() => {
    let active = true;
    let lease = null;
    setState({ source: source || "", url: "", direct: false });
    if (!source) return () => { active = false; };

    import("./artworkImageCache.js")
      .then(({ acquireArtworkImage }) => acquireArtworkImage(source))
      .then((result) => {
        if (!active) {
          result.release();
          return;
        }
        lease = result;
        setState({ source, url: result.url, direct: result.direct });
      })
      .catch(() => {
        if (active) setState({ source, url: source, direct: true });
      });

    return () => {
      active = false;
      lease?.release();
    };
  }, [source]);

  return state.source === (source || "")
    ? state
    : { source: source || "", url: "", direct: false };
}