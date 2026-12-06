import { API_BASE } from "./api/client.js";
import { getMediaChunk, MEDIA_CHUNK_SIZE } from "./mediaStore.js";
import { cacheNetworkMediaResponse } from "./mediaNetworkCache.js";

const RETRYABLE_HTTP_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504]);
export function isRetryableDownloadError(error) {
  if (!error || error.name === "AbortError") return false;
  if (error.retryable === true) return true;
  const status = Number(error.status ?? error.statusCode ?? 0);
  if (status) return RETRYABLE_HTTP_STATUSES.has(status);
  return error instanceof TypeError || error.name === "NetworkError";
}
function retryAfterMilliseconds(value) {
  if (value == null || value === "") return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(30000, seconds * 1000);
  const date = Date.parse(String(value));
  return Number.isFinite(date) ? Math.max(0, Math.min(30000, date - Date.now())) : null;
}
function waitForRetry(delay, signal) {
  if (signal?.aborted) return Promise.reject(new DOMException("Download cancelled.", "AbortError"));
  return new Promise((resolve, reject) => {
    const timer = globalThis.setTimeout(() => { signal?.removeEventListener?.("abort", abort); resolve(); }, delay);
    const abort = () => { globalThis.clearTimeout(timer); signal?.removeEventListener?.("abort", abort); reject(new DOMException("Download cancelled.", "AbortError")); };
    signal?.addEventListener?.("abort", abort, { once: true });
  });
}
export async function retryDownloadRequest(operation, options = {}) {
  const signal = options.signal ?? null;
  const attempts = Math.max(1, Math.trunc(Number(options.maxAttempts) || 5));
  const baseDelay = Math.max(0, Number(options.baseDelayMs) || 500);
  const maxDelay = Math.max(baseDelay, Number(options.maxDelayMs) || 8000);
  const wait = options.wait ?? waitForRetry;
  const random = options.random ?? Math.random;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    if (signal?.aborted) throw new DOMException("Download cancelled.", "AbortError");
    try { return await operation(attempt); }
    catch (error) {
      if (attempt >= attempts || !isRetryableDownloadError(error) || signal?.aborted) throw error;
      const retryAfter = retryAfterMilliseconds(error.retryAfter ?? error.headers?.get?.("Retry-After"));
      const exponential = Math.min(maxDelay, baseDelay * (2 ** (attempt - 1)));
      const jitter = Math.floor(Math.max(0, Math.min(1, Number(random()) || 0)) * 350);
      await wait(retryAfter ?? exponential + jitter, signal);
    }
  }
  throw new Error("Download retry loop exited unexpectedly.");
}
function apiUrl(path) {
  const base = API_BASE.replace(/\/+$/, "");
  if (path.startsWith("/api/")) return base + path.slice(4);
  return base + (path.startsWith("/") ? path : "/" + path);
}
async function fetchAudioRange({ trackId, byteStart, byteEnd, signal }) {
  const response = await fetch(apiUrl("/api/audio/" + encodeURIComponent(trackId)), {
    method: "GET", credentials: "include", cache: "no-cache",
    headers: { Range: "bytes=" + byteStart + "-" + byteEnd }, signal,
  });
  if (response.status !== 206) {
    const error = new Error("Unable to download audio range (" + response.status + ").");
    error.status = response.status;
    error.retryAfter = response.headers?.get?.("Retry-After") ?? null;
    void response.body?.cancel?.().catch?.(() => {});
    throw error;
  }
  return response;
}
async function missingRanges({ trackId, mediaVersion, byteStart, byteEnd, fileSize }) {
  const first = Math.floor(byteStart / MEDIA_CHUNK_SIZE);
  const last = Math.floor(byteEnd / MEDIA_CHUNK_SIZE);
  const missing = [];
  let current = null;
  for (let index = first; index <= last; index += 1) {
    const start = index * MEDIA_CHUNK_SIZE;
    const end = Math.min(start + MEDIA_CHUNK_SIZE - 1, fileSize - 1);
    const chunk = await getMediaChunk(trackId, mediaVersion, index);
    const valid = Boolean(chunk && chunk.byteStart === start && chunk.byteLength === end - start + 1);
    if (valid) { if (current) missing.push(current); current = null; continue; }
    if (current && current.byteEnd + 1 === start) current.byteEnd = end;
    else { if (current) missing.push(current); current = { byteStart: start, byteEnd: end }; }
  }
  if (current) missing.push(current);
  return missing;
}
export async function downloadRangeWithRetry(range, signal = range.signal ?? null) {
  return retryDownloadRequest(async () => {
    const missing = await missingRanges(range);
    for (const segment of missing) {
      const response = await fetchAudioRange({ ...segment, trackId: range.trackId, signal });
      try {
        await cacheNetworkMediaResponse({
          response, trackId: range.trackId, mediaVersion: range.mediaVersion,
          byteStart: segment.byteStart, byteEnd: segment.byteEnd, fileSize: range.fileSize,
        });
      } catch (error) {
        if (error instanceof RangeError || error instanceof TypeError) error.retryable = true;
        throw error;
      }
    }
    if ((await missingRanges(range)).length === 0) return true;
    const error = new Error("Audio range was received but its media chunks are incomplete.");
    error.retryable = true;
    throw error;
  }, { signal, maxAttempts: 5, baseDelayMs: 500, maxDelayMs: 8000 });
}
