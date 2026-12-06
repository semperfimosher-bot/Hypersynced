function trackDownloadIdentity(
  track,
) {
  const trackId =
    String(
      track?.id ??
      track?.trackId ??
      "",
    );

  return trackId;
}


export function findMissingPlaylistTracks(
  livePlaylist,
  downloadedPlaylist,
) {
  const liveTracks =
    Array.isArray(
      livePlaylist?.tracks,
    )
      ? livePlaylist.tracks
      : [];

  const downloadedTracks =
    Array.isArray(
      downloadedPlaylist?.tracks,
    )
      ? downloadedPlaylist.tracks
      : [];

  const downloadedKeys =
    new Set(
      downloadedTracks.map(
        trackDownloadIdentity,
      ),
    );

  return liveTracks.filter(
    (track) =>
      !downloadedKeys.has(
        trackDownloadIdentity(
          track,
        ),
      ),
  );
}


export function playlistUpdateKey(
  playlist,
  missingTracks,
) {
  return [
    String(
      playlist?.id ?? "",
    ),
    ...(
      Array.isArray(
        missingTracks,
      )
        ? missingTracks.map(
            trackDownloadIdentity,
          )
        : []
    ),
  ].join("|");
}



export function mergeDetectedPlaylistUpdates(
  current,
  detected,
) {
  const currentItems =
    Array.isArray(
      current,
    )
      ? current
      : [];

  const detectedItems =
    Array.isArray(
      detected,
    )
      ? detected
      : [];

  return detectedItems.map(
    (update) => {
      const existing =
        currentItems.find(
          (item) =>
            item?.key ===
            update?.key,
        );

      return (
        existing?.status ===
          "downloading"
          ? existing
          : update
      );
    },
  );
}


export function missingPlaylistDownloadProgress(
  missingTracks,
  trackProgress,
) {
  const tracks =
    Array.isArray(
      missingTracks,
    )
      ? missingTracks
      : [];

  if (
    tracks.length ===
    0
  ) {
    return 1;
  }

  const progress =
    tracks.reduce(
      (
        total,
        track,
      ) => {
        const raw =
          Number(
            trackProgress?.[
              String(
                track?.id ??
                  "",
              )
            ]?.progress ??
              0,
          );

        return (
          total +
          (
            Number.isFinite(
              raw,
            )
              ? Math.max(
                  0,
                  Math.min(
                    1,
                    raw,
                  ),
                )
              : 0
          )
        );
      },
      0,
    ) /
    tracks.length;

  return (
    Number.isFinite(
      progress,
    )
      ? progress
      : 0
  );
}


export function buildPersistedPlaylistDownloadSnapshot(job, records = []) {
  if (!job?.playlistId || !job?.ownerKey) return null;
  const totalBytes = Math.max(0, Number(job.totalBytes) || 0);
  const measuredBytes = (Array.isArray(records) ? records : []).reduce((sum, record) => sum + Math.max(0, Number(record?.cachedBytes) || 0), 0);
  const savedBytes = Math.max(0, Number(job.downloadedBytes) || 0);
  const downloadedBytes = Math.min(totalBytes || Number.MAX_SAFE_INTEGER, Math.max(measuredBytes, savedBytes));
  const progress = totalBytes > 0 ? Math.max(0, Math.min(1, downloadedBytes / totalBytes)) : 0;
  const state = job.state === "complete" ? "downloaded" : job.state === "downloading" || job.state === "error" || job.state === "paused" ? "paused" : "queued";
  const trackProgress = Object.fromEntries((Array.isArray(records) ? records : []).filter((record) => record?.trackId).map((record) => [String(record.trackId), { status: record.state === "PINNED" ? "downloaded" : Number(record.cachedBytes) > 0 ? "downloading" : "queued", progress: record.state === "PINNED" ? 1 : 0 }]));
  return { ownerKey: String(job.ownerKey), playlistId: String(job.playlistId), jobId: String(job.id ?? ""), state, progress: state === "downloaded" ? 1 : progress, downloadedBytes: state === "downloaded" ? totalBytes : downloadedBytes, totalBytes, trackKeys: Array.isArray(job.trackKeys) ? job.trackKeys : [], trackProgress, updatedAt: Number(job.updatedAt) || 0 };
}

export function isVisiblePlaylistDownloadJob(job, ownerKey) {
  const state = String(job?.state ?? "").toLowerCase();
  const ownerMatches = String(job?.ownerKey ?? "") === String(ownerKey ?? "");
  const isPlaylist = job?.kind === "playlist" || String(job?.id ?? "").startsWith("playlist:");
  return ownerMatches && isPlaylist && ["complete", "downloading", "paused", "error"].includes(state);
}
