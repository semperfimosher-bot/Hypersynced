import test from "node:test";
import assert from "node:assert/strict";

import {
  findMissingPlaylistTracks,
  mergeDetectedPlaylistUpdates,
  missingPlaylistDownloadProgress,
  playlistUpdateKey,
} from "./playlistDownloadUpdates.js";


test(
  "generated playlist update detection returns only new offline media",
  () => {
    const livePlaylist = {
      id: "playlist-1",
      tracks: [
        {
          id: "track-1",
          media_version: "v1",
        },
        {
          id: "track-2",
          media_version: "v1",
        },
        {
          id: "track-3",
          media_version: "v1",
        },
      ],
    };

    const downloadedPlaylist = {
      id: "playlist-1",
      tracks: [
        {
          id: "track-1",
          media_version: "v1",
        },
        {
          id: "track-2",
          media_version: "v1",
        },
      ],
    };

    const missing =
      findMissingPlaylistTracks(
        livePlaylist,
        downloadedPlaylist,
      );

    assert.deepEqual(
      missing.map(
        (track) => track.id,
      ),
      ["track-3"],
    );

    assert.equal(
      playlistUpdateKey(
        livePlaylist,
        missing,
      ),
      "playlist-1|track-3",
    );
  },
);


test(
  "changed media versions do not count as newly added playlist songs",
  () => {
    const missing =
      findMissingPlaylistTracks(
        {
          id: "playlist-2",
          tracks: [
            {
              id: "track-1",
              media_version:
                "v2",
            },
          ],
        },
        {
          id: "playlist-2",
          tracks: [
            {
              id: "track-1",
              media_version:
                "v1",
            },
          ],
        },
      );

    assert.equal(
      missing.length,
      0,
    );
  },
);


test(
  "detected updates preserve an active download for the same key",
  () => {
    const downloading = {
      key: "playlist|track",
      status: "downloading",
      progress: 0.45,
    };

    const merged =
      mergeDetectedPlaylistUpdates(
        [
          downloading,
        ],
        [
          {
            key: "playlist|track",
            status: "ready",
            progress: 0,
          },
          {
            key: "other|track",
            status: "ready",
            progress: 0,
          },
        ],
      );

    assert.equal(
      merged[0],
      downloading,
    );

    assert.equal(
      merged[1].key,
      "other|track",
    );
  },
);


test(
  "missing playlist progress averages only missing tracks safely",
  () => {
    const missing = [
      {
        id: "one",
      },
      {
        id: "two",
      },
    ];

    assert.equal(
      missingPlaylistDownloadProgress(
        missing,
        {
          one: {
            progress: 0.5,
          },
          two: {
            progress: 1,
          },
        },
      ),
      0.75,
    );

    assert.equal(
      missingPlaylistDownloadProgress(
        [],
        {},
      ),
      1,
    );

    assert.equal(
      missingPlaylistDownloadProgress(
        missing,
        {
          one: {
            progress: 4,
          },
          two: {
            progress: -2,
          },
        },
      ),
      0.5,
    );
  },
);


test("persisted playlist download state restores progress and resumes interrupted jobs", async () => {
  const { buildPersistedPlaylistDownloadSnapshot } = await import("./playlistDownloadUpdates.js");
  const snapshot = buildPersistedPlaylistDownloadSnapshot({ id: "playlist:user:one", ownerKey: "user", playlistId: "one", state: "downloading", totalBytes: 1000, downloadedBytes: 100, trackKeys: ["a:v1", "b:v1"] }, [{ cachedBytes: 350 }, { cachedBytes: 250 }]);
  assert.equal(snapshot.state, "paused");
  assert.equal(snapshot.progress, 0.6);
  assert.equal(snapshot.downloadedBytes, 600);
  const complete = buildPersistedPlaylistDownloadSnapshot({ id: "job", ownerKey: "user", playlistId: "one", state: "complete", totalBytes: 1000 }, []);
  assert.equal(complete.state, "downloaded");
  assert.equal(complete.progress, 1);
});
