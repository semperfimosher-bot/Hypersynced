import { warmTrackPlayback } from "./mediaPlayback.js";
import {
  cancelQueuedResourceWarmTasks,
  enqueueResourceWarmTask,
} from "./resourceWarmScheduler.js";

export const LIBRARY_AUDIO_WARM_BYTES = 4 * 1024 * 1024;
export const LIBRARY_AUDIO_WARM_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
export const LIBRARY_AUDIO_CACHE_BUDGET_BYTES = 128 * 1024 * 1024;
export const LIBRARY_AUDIO_WARM_CONCURRENCY = 1;

const pending = new Map();
let active = 0;
const queue = [];

function normalizedTrack(track) {
  const id = String(track?.id ?? "").trim();
  const mediaVersion = track?.mediaVersion ?? track?.media_version ?? null;
  const fileSize = Number(track?.fileSize ?? track?.file_size);
  if (!id || !mediaVersion || !Number.isSafeInteger(fileSize) || fileSize <= 0) return null;
  return {
    id,
    meta: {
      mediaVersion,
      fileSize,
      mimeType: track?.mimeType ?? track?.mime_type ?? "audio/mpeg",
      durationSeconds: track?.durationSeconds ?? track?.duration_seconds ?? null,
    },
  };
}

export function getLibraryAudioWarmBudget({ usage, quota } = {}) {
  const safeQuota = Number(quota);
  if (!Number.isFinite(safeQuota) || safeQuota <= 0) return 0;
  const proportionalBudget = Math.floor(safeQuota * 0.15);
  const budget = Math.min(LIBRARY_AUDIO_CACHE_BUDGET_BYTES, proportionalBudget);
  const used = Math.max(0, Number(usage) || 0);
  return Math.max(0, budget - used);
}

async function hasWarmStorageBudget(bytes) {
  if (typeof navigator === "undefined" || typeof navigator.storage?.estimate !== "function") return false;
  try {
    const estimate = await navigator.storage.estimate();
    return getLibraryAudioWarmBudget(estimate) >= bytes;
  } catch {
    return false;
  }
}

function schedulePump() {
  const run = () => { void pump(); };
  if (typeof globalThis.requestIdleCallback === "function") {
    globalThis.requestIdleCallback(run, { timeout: 5000 });
  } else {
    globalThis.setTimeout?.(run, 1200);
  }
}

async function pump() {
  if (active >= LIBRARY_AUDIO_WARM_CONCURRENCY || globalThis.navigator?.onLine === false) return;
  const item = queue.shift();
  if (!item) return;
  active += 1;
  try {
    const warmBytes = Math.min(LIBRARY_AUDIO_WARM_BYTES, item.meta.fileSize);
    const task = enqueueResourceWarmTask(
      `audio:${item.id}|${item.meta.mediaVersion}`,
      {
        owner: "library-audio",
        priority: 10,
        run: async () => {
          if (!await hasWarmStorageBudget(warmBytes)) return false;
          return warmTrackPlayback(item.id, item.meta, {
            useStableMediaRoute: true,
            warmBytes,
            warmRetentionMs: LIBRARY_AUDIO_WARM_RETENTION_MS,
          });
        },
      },
    );
    if (task.accepted) await task.promise;
  } catch {
    // Cache warming is best-effort; playback and library actions remain unaffected.
  } finally {
    active -= 1;
    pending.delete(item.id + "|" + item.meta.mediaVersion);
    if (queue.length) schedulePump();
  }
}

export function warmLibraryPlaylistTracks(tracks) {
  if (!Array.isArray(tracks) || globalThis.navigator?.onLine === false) return 0;
  let added = 0;
  for (const track of tracks) {
    const item = normalizedTrack(track);
    if (!item) continue;
    const key = item.id + "|" + item.meta.mediaVersion;
    if (pending.has(key)) continue;
    pending.set(key, true);
    queue.push(item);
    added += 1;
  }
  if (added) schedulePump();
  return added;
}

export function clearLibraryAudioWarmQueue() {
  const count = queue.length;
  queue.length = 0;
  pending.clear();
  cancelQueuedResourceWarmTasks("library-audio");
  return count;
}

if (typeof globalThis.window?.addEventListener === "function") {
  globalThis.window.addEventListener("online", () => {
    if (queue.length) schedulePump();
  });
}


// Warm tracks quietly after any confirmed add-to-library path.
if (typeof globalThis.window?.addEventListener === "function") {
  globalThis.window.addEventListener("hypersync:library-changed", (event) => {
    const detail = event?.detail;
    if (detail?.phase !== "confirmed" || detail?.saved !== true) return;
    const tracks = detail?.playlist?.tracks;
    if (Array.isArray(tracks) && tracks.length) warmLibraryPlaylistTracks(tracks);
  });
}
