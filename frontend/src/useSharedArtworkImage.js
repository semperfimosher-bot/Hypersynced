import { useEffect, useState } from "react";
export function useSharedArtworkImage(source) {
  const [state, setState] = useState(null);
  useEffect(() => {
    let active = true, lease;
    if (!source) { setState(null); return () => { active = false; }; }
    import("./artworkImageCache.js")
      .then(({ acquireArtworkImage }) => acquireArtworkImage(source))
      .then((result) => {
        if (!active) { result.release(); return; }
        lease = result;
        setState({ source, url: result.url, direct: result.direct });
      })
      .catch(() => active && setState({ source, url: source, direct: true }));
    return () => { active = false; lease?.release(); };
  }, [source]);
  return state?.source === source ? state : { source: source || "", url: "", direct: false };
}