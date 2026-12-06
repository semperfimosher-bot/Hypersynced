import test from "node:test";
import assert from "node:assert/strict";


function createStorage() {
  const values =
    new Map();

  return {
    getItem(key) {
      return values.has(key)
        ? values.get(key)
        : null;
    },

    setItem(key, value) {
      values.set(
        key,
        String(value),
      );
    },

    removeItem(key) {
      values.delete(
        key,
      );
    },

    clear() {
      values.clear();
    },
  };
}


if (
  typeof globalThis.localStorage ===
  "undefined"
) {
  globalThis.localStorage =
    createStorage();
}

if (
  typeof globalThis.sessionStorage ===
  "undefined"
) {
  globalThis.sessionStorage =
    createStorage();
}


async function loadDownloadMath() {
  return import(
    "./offlineDownloadMath.js"
  );
}


test(
  "resume storage math counts only missing bytes",
  async () => {
    const {
      getMissingDownloadBytes,
    } =
      await loadDownloadMath();

    assert.equal(
      getMissingDownloadBytes(
        1_000_000,
        {
          cachedBytes:
            750_000,
        },
      ),
      250_000,
    );
  },
);


test(
  "resume storage math clamps stale cached-byte metadata",
  async () => {
    const {
      getMissingDownloadBytes,
    } =
      await loadDownloadMath();

    assert.equal(
      getMissingDownloadBytes(
        1_000_000,
        {
          cachedBytes:
            2_000_000,
        },
      ),
      0,
    );

    assert.equal(
      getMissingDownloadBytes(
        1_000_000,
        {
          cachedBytes:
            -100,
        },
      ),
      1_000_000,
    );
  },
);


test(
  "resume storage math rejects invalid file sizes safely",
  async () => {
    const {
      getMissingDownloadBytes,
    } =
      await loadDownloadMath();

    assert.equal(
      getMissingDownloadBytes(
        0,
        {
          cachedBytes:
            10,
        },
      ),
      0,
    );

    assert.equal(
      getMissingDownloadBytes(
        Number.NaN,
        null,
      ),
      0,
    );
  },
);

test(
  "playlist download workers scale up to six tracks and remain bounded",
  async () => {
    const {
      getOfflineDownloadWorkerCount,
    } = await loadDownloadMath();

    assert.equal(getOfflineDownloadWorkerCount(0), 0);
    assert.equal(getOfflineDownloadWorkerCount(3), 3);
    assert.equal(getOfflineDownloadWorkerCount(12), 6);
    assert.equal(getOfflineDownloadWorkerCount(12, 2), 2);
    assert.equal(getOfflineDownloadWorkerCount(12, 100), 6);
    assert.equal(getOfflineDownloadWorkerCount(12, -4), 1);
  },
);

test("partial and failed playlist jobs stay visible with completed tracks marked", async () => {
  const { isVisiblePlaylistDownloadJob, buildPersistedPlaylistDownloadSnapshot } = await import("./playlistDownloadUpdates.js");
  for (const state of ["downloading", "paused", "error", "complete"]) {
    assert.equal(isVisiblePlaylistDownloadJob({ id: "playlist:user:one", kind: "playlist", ownerKey: "user", state }, "user"), true);
  }
  assert.equal(isVisiblePlaylistDownloadJob({ id: "playlist:other:one", kind: "playlist", ownerKey: "other", state: "error" }, "user"), false);
  const snapshot = buildPersistedPlaylistDownloadSnapshot({ id: "playlist:user:one", ownerKey: "user", playlistId: "one", state: "error", totalBytes: 1000 }, [
    { trackId: "done", state: "PINNED", cachedBytes: 600 },
    { trackId: "pending", state: "PARTIAL", cachedBytes: 100 },
  ]);
  assert.equal(snapshot.state, "paused");
  assert.equal(snapshot.trackProgress.done.status, "downloaded");
  assert.equal(snapshot.trackProgress.pending.status, "downloading");
});

test("download range retries 502/503 and respects Retry-After", async () => {
  const { retryDownloadRequest, isRetryableDownloadError } = await import("./offlineDownloadRange.js");
  let calls = 0;
  const delays = [];
  const value = await retryDownloadRequest(async () => {
    calls += 1;
    if (calls < 3) { const error = new Error("temporary gateway failure"); error.status = 503; throw error; }
    return "complete";
  }, { wait: async (delay) => delays.push(delay), random: () => 0 });
  assert.equal(value, "complete");
  assert.equal(calls, 3);
  assert.deepEqual(delays, [500, 1000]);
  assert.equal(isRetryableDownloadError(Object.assign(new Error("missing"), { status: 404 })), false);
  assert.equal(isRetryableDownloadError(new DOMException("cancelled", "AbortError")), false);
  const retryAfter = [];
  let first = true;
  await retryDownloadRequest(async () => {
    if (first) { first = false; const error = new Error("busy"); error.status = 503; error.retryAfter = "2"; throw error; }
    return true;
  }, { wait: async (delay) => retryAfter.push(delay) });
  assert.deepEqual(retryAfter, [2000]);
});
