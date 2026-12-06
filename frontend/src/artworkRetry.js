function currentImageSource(image) {
  if (typeof image?.getAttribute === "function") return image.getAttribute("src");
  return image?.src ?? image?.currentSrc ?? "";
}
export function retryTransientArtwork(event, source) {
  const image = event?.currentTarget;
  if (!image) return false;
  const requestedSource = String(source ?? image.currentSrc ?? image.src ?? "");
  if (!/^https?:\/\//i.test(requestedSource)) return false;
  let artworkPath = "";
  try { artworkPath = new URL(requestedSource, "https://local.invalid").pathname; } catch { return false; }
  if (!artworkPath.startsWith("/api/") && !artworkPath.startsWith("/__hypersync/artwork/")) return false;
  if (image.dataset.artworkRetrySource && image.dataset.artworkRetrySource !== requestedSource) resetArtworkRetry(image);
  const attempts = Number(image.dataset.artworkRetryCount ?? 0);
  if (attempts >= 6) return false;
  const nextAttempt = attempts + 1;
  image.dataset.artworkRetryCount = String(nextAttempt);
  image.dataset.artworkRetrySource = requestedSource;
  const baseDelay = Math.min(15_000, 1_000 * (2 ** attempts));
  const jitter = Math.floor(Math.random() * 350);
  window.setTimeout(() => {
    if (!image.isConnected || String(currentImageSource(image) ?? "") !== requestedSource) return;
    image.src = requestedSource;
  }, baseDelay + jitter);
  return true;
}
export function resetArtworkRetry(image) {
  if (!image?.dataset) return;
  delete image.dataset.artworkRetryCount;
  delete image.dataset.artworkRetrySource;
  if (image.style) image.style.display = "";
  if (image.nextElementSibling?.style) image.nextElementSibling.style.display = "none";
}
