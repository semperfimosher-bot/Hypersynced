export function getMissingDownloadBytes(
  fileSize,
  record = null,
) {
  const normalizedSize =
    Number(
      fileSize,
    );

  if (
    !Number.isSafeInteger(
      normalizedSize,
    ) ||
    normalizedSize <= 0
  ) {
    return 0;
  }

  const cachedBytes =
    Number.isFinite(
      record?.cachedBytes,
    )
      ? Math.max(
          0,
          Math.min(
            normalizedSize,
            record.cachedBytes,
          ),
        )
      : 0;

  return Math.max(
    0,
    normalizedSize -
      cachedBytes,
  );
}

export function getOfflineDownloadWorkerCount(
  pendingTrackCount,
  requestedConcurrency = 6,
) {
  const pending = Math.max(
    0,
    Math.trunc(Number(pendingTrackCount) || 0),
  );
  const requested = Math.max(
    1,
    Math.trunc(Number(requestedConcurrency) || 1),
  );

  return Math.min(
    pending,
    requested,
    6,
  );
}

const RETRYABLE_DOWNLOAD_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504]);
export function isRetryableDownloadError(error) {
  if (!error || error.name === "AbortError") return false;
  if (error.retryable === true) return true;
  const status = Number(error.status ?? error.statusCode ?? 0);
  if (status) return RETRYABLE_DOWNLOAD_STATUSES.has(status);
  return error instanceof TypeError || error.name === "NetworkError";
}
function retryAfterMilliseconds(value) {
  if (value == null || value === "") return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(30000, seconds * 1000);
  const date = Date.parse(String(value));
  return Number.isFinite(date) ? Math.max(0, Math.min(30000, date - Date.now())) : null;
}
function waitForDownloadRetry(delay, signal) {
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
  const wait = options.wait ?? waitForDownloadRetry;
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
