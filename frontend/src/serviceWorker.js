import { matchAppShell } from "./appShellCache.js";
import { readBoundedResponse } from "./boundedResponse.js";
import {
  clearAllMediaDatabases,
  cleanupExpiredMedia,
  getArtwork,
  getMediaRecord,
  MEDIA_CHUNK_SIZE,
} from "./mediaStore.js";
import {
  getArtworkCacheResponse,
  putArtworkCacheResponse,
} from "./artworkCacheStorage.js";

import {
  createCachedMediaRangeResponse,
} from "./mediaCacheResponse.js";

import {
  cacheNetworkMediaResponse,
} from "./mediaNetworkCache.js";

import {
  createMediaRangeStreamResponse,
  MEDIA_NETWORK_WINDOW_SIZE,
} from "./mediaStreamResponse.js";

const MEDIA_ROUTE_PREFIX =
  "/__hypersync/media/";

const ARTWORK_ROUTE_PREFIX =
  "/__hypersync/artwork/";

const DEFAULT_API_BASE_URL =
  import.meta.env
    ?.VITE_API_BASE_URL ??
  "/api";
const BUILD_MANIFEST = globalThis.__HYPERSYNC_BUILD_MANIFEST__ ?? null;
const APP_SHELL_CACHE = BUILD_MANIFEST
  ? `hypersync-app-shell-${BUILD_MANIFEST.revision}`
  : "hypersync-app-shell-v3";

const MAX_CACHED_ARTWORK_BYTES =
  12 * 1024 * 1024;

const MAX_ARTWORK_SOURCE_ENTRIES = 500;
const artworkSources = new Map();

function artworkSourceKey(trackId, artworkVersion) {
  return String(trackId ?? "") + "|" + String(artworkVersion ?? "");
}

export function rememberArtworkSources(sources, now = Date.now()) {
  let stored = 0;
  for (const source of Array.isArray(sources) ? sources : []) {
    const trackId = String(source?.trackId ?? "").trim();
    const artworkVersion = String(source?.artworkVersion ?? "").trim();
    const url = String(source?.url ?? "").trim();
    const expiresAt = Number(source?.expiresAt);
    if (!trackId || !artworkVersion || !/^https:\/\//i.test(url) || !Number.isFinite(expiresAt) || expiresAt <= now + 10_000) continue;
    const key = artworkSourceKey(trackId, artworkVersion);
    artworkSources.delete(key);
    artworkSources.set(key, { url, expiresAt });
    stored += 1;
  }
  while (artworkSources.size > MAX_ARTWORK_SOURCE_ENTRIES) {
    artworkSources.delete(artworkSources.keys().next().value);
  }
  return stored;
}

function getArtworkSource(identity, now = Date.now()) {
  if (!identity?.artworkVersion) return null;
  const key = artworkSourceKey(identity.trackId, identity.artworkVersion);
  const source = artworkSources.get(key);
  if (!source) return null;
  if (source.expiresAt <= now + 10_000) {
    artworkSources.delete(key);
    return null;
  }
  artworkSources.delete(key);
  artworkSources.set(key, source);
  return source;
}

const NAVIGATION_NETWORK_TIMEOUT_MS =
  3500;

export class AppShellBuildMismatchError extends Error {
  constructor() {
    super("Navigation belongs to a different application build.");
    this.name = "AppShellBuildMismatchError";
  }
}

const MEDIA_CLEANUP_INTERVAL_MS =
  6 * 60 * 60 * 1000;

let lastMediaCleanupAt =
  Date.now();


function buildScopedDocumentUrl(value) {
  const url = new URL(value, self.location.origin);
  if (BUILD_MANIFEST?.revision) {
    // A deployment-specific cache key prevents Cloudflare/Varnish or an
    // intermediary from returning HTML cached for a different worker build.
    url.searchParams.set("__hypersync_build", BUILD_MANIFEST.revision);
  }
  return url.href;
}

async function fetchShellResource(url, consume) {
  const controller = new AbortController();
  let timeout;
  let resource;
  try {
    return await Promise.race([
      (async () => {
        const asset = await fetch(buildScopedDocumentUrl(url), { cache: "no-store", signal: controller.signal });
        resource = asset;
        if (!asset.ok) throw new Error(`App shell asset unavailable: ${url}`);
        return consume(asset, controller.signal);
      })(),
      new Promise((_, reject) => {
        timeout = setTimeout(() => {
          controller.abort();
          void resource?.body?.cancel().catch(() => {});
          reject(new Error("App shell asset timed out."));
        }, 10000);
      }),
    ]);
  } finally { clearTimeout(timeout); }
}

function cacheStorageFailure(error) {
  const failure = error instanceof Error ? error : new Error(String(error));
  failure.cacheStorageFailure = true;
  return failure;
}

function cacheShellAsset(cache, url) {
  return fetchShellResource(url, async (asset) => {
    try {
      await cache.put(url, asset);
    } catch (error) {
      throw cacheStorageFailure(error);
    }
  });
}

async function matchRetainedShellAsset(cache, request) {
  const current = cache
    ? await matchAppShell(cache, request, self.location.origin).catch(() => undefined)
    : undefined;
  if (current) return current;
  if (!/\/assets\/[^/]+-[\w-]+\.(?:m?js|css)$/.test(new URL(request.url).pathname)) return undefined;
  const keys = await caches.keys().catch(() => []);
  for (const key of keys.reverse()) {
    if (key === APP_SHELL_CACHE || !key.startsWith("hypersync-app-shell-")) continue;
    const retained = await caches.open(key).catch(() => null);
    const match = retained
      ? await matchAppShell(retained, request, self.location.origin).catch(() => undefined)
      : undefined;
    if (match) return match;
  }
  return undefined;
}

async function precacheAppShell(navigationResponse = null) {
  const cache = await caches.open(APP_SHELL_CACHE);

  // A build-scoped cache only receives its root document after every required
  // script/style has been stored. Rechecking every lazy chunk on every SPA
  // navigation adds work without improving the active shell. Keep the full
  // inventory pass for install/offline preparation and incomplete new shells.
  if (navigationResponse) {
    const existingShell = await cache.match("/");
    if (existingShell) {
      const existingHtml = new TextDecoder().decode(
        await readBoundedResponse(existingShell.clone(), 1024 * 1024),
      );
      if (
        BUILD_MANIFEST &&
        existingHtml.includes(`content="${BUILD_MANIFEST.revision}"`)
      ) {
        return;
      }
    }
  }

  const readDocument = async (response, signal) => {
    if (!response.ok) throw new Error("App shell is unavailable.");
    return { response, html: new TextDecoder().decode(await readBoundedResponse(response.clone(), 1024 * 1024, { signal })) };
  };
  const { response, html } = navigationResponse
    ? await readDocument(navigationResponse)
    : await fetchShellResource("/", readDocument);
  if (BUILD_MANIFEST && !html.includes(`content="${BUILD_MANIFEST.revision}"`)) {
    throw new AppShellBuildMismatchError();
  }
  const referencedUrls = [...html.matchAll(/(?:src|href)=["']([^"']+)["']/g)]
    .map((match) => match[1]);
  const assetUrls = [...new Set([
    ...(BUILD_MANIFEST?.assets ?? []),
    ...referencedUrls,
    "/site.webmanifest",
    "/favicon.svg",
    "/apple-touch-icon.png",
    "/icon-192.png",
    "/icon-512.png",
    "/hypersync-home-hero.png",
  ].filter((value) => value && !value.startsWith("data:"))
    .map((value) => new URL(value, self.location.origin))
    .filter((url) => url.origin === self.location.origin)
    .map((url) => url.href))];

  // Scripts/styles are required for a usable shell. Optional artwork must not
  // prevent installation, but a failed bundle must never replace working HTML.
  const results = [];
  let nextAsset = 0;
  await Promise.all(Array.from({ length: Math.min(4, assetUrls.length) }, async () => {
    while (nextAsset < assetUrls.length) {
      const index = nextAsset++;
      const url = assetUrls[index];
      try {
        if (!(/\/assets\/[^/]+-[\w-]+\.(?:m?js|css)$/.test(new URL(url).pathname)
            && await matchAppShell(cache, new Request(url), self.location.origin).catch(() => undefined))) {
          await cacheShellAsset(cache, url);
        }
        results[index] = { status: "fulfilled" };
      } catch (reason) {
        results[index] = { status: "rejected", reason };
      }
    }
  }));
  for (let index = 0; index < results.length; index += 1) {
    if (/\.(?:m?js|css)$/.test(new URL(assetUrls[index]).pathname)
        && results[index].status === "rejected") {
      throw results[index].reason;
    }
  }
  // Publish the entry point only after its required assets are safely stored.
  try {
    await cache.put("/", response);
  } catch (error) {
    throw cacheStorageFailure(error);
  }
}

globalThis.self?.addEventListener?.(
  "install",
  (event) => {
    event.waitUntil(
      (
        async () => {
          try {
            await precacheAppShell();
            await self.skipWaiting();
          } catch (error) {
            try {
              const cache = await caches.open(APP_SHELL_CACHE);
              if (!await cache.match("/")) await caches.delete?.(APP_SHELL_CACHE);
            } catch { /* Preserve the original install failure. */ }

            // During a rolling deploy, the document can briefly belong to
            // the previous frontend build. Do not cache it under this build,
            // but let the worker install; online navigation retries precaching.
            if (error instanceof AppShellBuildMismatchError) {
              await self.skipWaiting();
              return;
            }

            throw error;
          }
        }
      )(),
    );
  },
);


export async function clearAllWorkerCaches() {
  const keys = await caches.keys();
  const ownedKeys = keys.filter(
    (key) =>
      key.startsWith("hypersync-") ||
      key.startsWith("hypersynced-"),
  );

  await Promise.allSettled(
    ownedKeys.map((key) => caches.delete(key)),
  );

  return ownedKeys;
}


globalThis.self?.addEventListener?.(
  "message",
  (event) => {
    const type =
      event.data?.type;

    if (
      type ===
      "HYPERSYNC_PREPARE_OFFLINE_APP"
    ) {
      const requestId =
        event.data?.requestId ??
        null;

      event.waitUntil(
        (
          async () => {
            let ok =
              true;

            try {
              await precacheAppShell();
            } catch {
              ok =
                false;
            }

            event.source?.postMessage?.({
              type:
                "HYPERSYNC_PREPARE_OFFLINE_APP_COMPLETE",

              requestId,

              ok,
            });
          }
        )(),
      );

      return;
    }

    if (
      type !==
      "HYPERSYNC_CLEAR_ALL_CLIENT_DATA"
    ) {
      return;
    }

    event.waitUntil(
      (
        async () => {
          await clearAllMediaDatabases()
            .catch(
              () => [],
            );

          await clearAllWorkerCaches()
            .catch(
              () => [],
            );

          event.source?.postMessage?.({
            type:
              "HYPERSYNC_CLEAR_ALL_CLIENT_DATA_COMPLETE",
          });
        }
      )(),
    );
  },
);


globalThis.self?.addEventListener?.(
  "activate",
  (event) => {
    event.waitUntil(
      (
        async () => {
          const keys =
            await caches.keys();

          // Keep one complete prior generation for tabs still executing its
          // modules. Failed installs without an entry point do not consume it.
          const activationKey = "/__hypersync/shell-activation";
          const existingShells = keys.filter((key) => key.startsWith("hypersync-app-shell-"));
          let maxOrder = 0;
          for (const [index, key] of existingShells.entries()) {
            const cache = await caches.open(key);
            if (!await cache.match("/")) continue;
            const stamp = await cache.match(activationKey);
            const order = Number((await stamp?.json().catch(() => null))?.order) || index + 1;
            maxOrder = Math.max(maxOrder, order);
          }

          // Stamp the active complete shell before choosing its predecessor.
          // Re-read CacheStorage after stamping so cleanup also sees caches
          // created during installation and does not retain an intermediate build.
          await (await caches.open(APP_SHELL_CACHE)).put(
            activationKey,
            Response.json({ order: Math.max(Date.now(), maxOrder + 1) }),
          );

          const refreshedShells = [...new Set((await caches.keys()).filter((key) => key.startsWith("hypersync-app-shell-")))];
          const completeShells = [];
          for (const [index, key] of refreshedShells.entries()) {
            const cache = await caches.open(key);
            if (!await cache.match("/")) continue;
            const stamp = await cache.match(activationKey);
            const order = Number((await stamp?.json().catch(() => null))?.order) || index + 1;
            completeShells.push({ key, order });
          }

          // Keep several complete generations, not just the immediately
          // previous one. Long-lived tabs can request lazy-loaded hashed
          // chunks after multiple deployments; pruning their build too early
          // turns otherwise healthy navigation into chunk-load 404 errors.
          const retainedShells = new Set(
            completeShells
              .sort((left, right) => right.order - left.order)
              .slice(0, 4)
              .map(({ key }) => key),
          );

          await Promise.all(
            refreshedShells
              .filter((key) => !retainedShells.has(key))
              .map((key) => caches.delete(key)),
          );

          await cleanupExpiredMedia()
            .catch(
              () => 0,
            );

          if (
            self.registration
              .navigationPreload
          ) {
            await self.registration
              .navigationPreload
              .enable()
              .catch(
                () => {},
              );
          }

          await self.clients.claim();
        }
      )(),
    );
  },
);

function parseMediaRoute(
  request,
) {
  const url =
    new URL(
      request.url,
    );

  if (
    !url.pathname.startsWith(
      MEDIA_ROUTE_PREFIX,
    )
  ) {
    return null;
  }

  const routeValue =
    url.pathname.slice(
      MEDIA_ROUTE_PREFIX.length,
    );

  const parts =
    routeValue.split(
      "/",
    );

  if (
    parts.length !== 2 ||
    !parts[0] ||
    !parts[1]
  ) {
    return null;
  }

  return {
    trackId:
      decodeURIComponent(
        parts[0],
      ),
    mediaVersion:
      decodeURIComponent(
        parts[1],
      ),
  };
}

function parseArtworkRoute(
  request,
) {
  const url =
    new URL(
      request.url,
    );

  if (
    !url.pathname.startsWith(
      ARTWORK_ROUTE_PREFIX,
    )
  ) {
    return null;
  }

  const trackId =
    url.pathname.slice(
      ARTWORK_ROUTE_PREFIX.length,
    );

  if (!trackId) {
    return null;
  }

  return {
    trackId:
      decodeURIComponent(
        trackId,
      ),
    artworkVersion:
      url.searchParams.get(
        "v",
      ),
  };
}


function createNetworkArtworkRequest(
  request,
  identity,
  apiBaseUrl,
) {
  const normalizedApiBaseUrl =
    String(
      apiBaseUrl,
    ).replace(
      /\/+$/,
      "",
    );

  const networkUrl =
    new URL(
      normalizedApiBaseUrl +
        "/catalog/tracks/" +
        encodeURIComponent(
          identity.trackId,
        ) +
        "/artwork",
      request.url,
    );

  if (identity.artworkVersion) {
    networkUrl.searchParams.set(
      "v",
      identity.artworkVersion,
    );
  }

  return new Request(
    networkUrl,
    {
      method: "GET",
      credentials: "include",
      cache: "no-cache",
    },
  );
}


export async function handleArtworkRequest(
  request,
  networkFallback,
  apiBaseUrl =
    DEFAULT_API_BASE_URL,
  scheduleBackgroundTask =
    null,
) {
  const identity =
    parseArtworkRoute(
      request,
    );

  if (!identity) {
    return networkFallback(
      request,
    );
  }

  const networkRequest =
    createNetworkArtworkRequest(
      request,
      identity,
      apiBaseUrl,
    );

  const source = getArtworkSource(identity);
  const fetchArtwork = async () => {
    if (source && source.expiresAt > Date.now() + 10_000) {
      try {
        const direct = await networkFallback(new Request(source.url, { method: "GET", credentials: "omit", cache: "no-cache" }));
        if (direct?.ok) return direct;
      } catch {
        // A storage CORS or transient failure falls back to the stable API route.
      }
    }
    return networkFallback(networkRequest);
  };

  const cachedResponse = await getArtworkCacheResponse(networkRequest);
  if (cachedResponse) {
    if (typeof scheduleBackgroundTask === "function" && shouldRefreshArtwork(request.url, cachedResponse)) {
      scheduleBackgroundTask(runArtworkRefresh(async () => {
        try {
          const refreshed = await fetchArtwork();
          if (!refreshed?.ok) {
            deferArtworkRefreshRetry(request.url);
            return null;
          }
          rememberArtworkRefresh(request.url);
          return putArtworkCacheResponse(networkRequest, refreshed, { maxBytes: MAX_CACHED_ARTWORK_BYTES });
        } catch {
          deferArtworkRefreshRetry(request.url);
          return null;
        }
      }));
    }
    return cachedResponse;
  }

  // Older builds stored track artwork in IndexedDB. Keep it readable during
  // rollout, then migrate the image response into the dedicated CacheStorage cache.
  const legacy = await getArtwork(identity.trackId).catch(() => null);
  const legacyVersionMatches = !identity.artworkVersion || legacy?.artworkVersion === identity.artworkVersion;
  if (legacyVersionMatches && legacy?.data instanceof ArrayBuffer && legacy.data.byteLength > 0) {
    const legacyResponse = new Response(legacy.data.slice(0), {
      status: 200,
      headers: {
        "Content-Type": legacy.mimeType || "image/jpeg",
        "Content-Length": String(legacy.data.byteLength),
        "Cache-Control": identity.artworkVersion ? "private, max-age=31536000, immutable" : "private, no-store",
      },
    });
    const migrate = putArtworkCacheResponse(networkRequest, legacyResponse, { maxBytes: MAX_CACHED_ARTWORK_BYTES });
    if (typeof scheduleBackgroundTask === "function") scheduleBackgroundTask(migrate);
    else await migrate;
    return legacyResponse;
  }

  const response = await fetchArtwork();
  if (response.ok && typeof scheduleBackgroundTask === "function") {
    scheduleBackgroundTask(putArtworkCacheResponse(networkRequest, response.clone(), { maxBytes: MAX_CACHED_ARTWORK_BYTES }));
  } else if (response.ok) {
    await putArtworkCacheResponse(networkRequest, response.clone(), { maxBytes: MAX_CACHED_ARTWORK_BYTES });
  }
  return response;
}


function createNetworkMediaRequest(
  request,
  trackId,
  apiBaseUrl,
) {
  const normalizedApiBaseUrl =
    String(
      apiBaseUrl,
    ).replace(
      /\/+$/,
      "",
    );

  const networkUrl =
    new URL(
      `${normalizedApiBaseUrl}/audio/${encodeURIComponent(
        trackId,
      )}`,
      request.url,
    );

  return new Request(
    networkUrl,
    {
      method:
        request.method,
      headers:
        request.headers,
      credentials:
        request.credentials,
      cache:
        request.cache,
      redirect:
        request.redirect,
      referrer:
        request.referrer,
      referrerPolicy:
        request.referrerPolicy,
      integrity:
        request.integrity,
      keepalive:
        request.keepalive,
      signal:
        request.signal,
    },
  );
}

function getCacheableNetworkRange(
  rangeHeader,
  fileSize,
) {
  const match =
    /^bytes=(\d+)-(\d+)$/.exec(
      rangeHeader ?? "",
    );

  if (!match) {
    return null;
  }

  const byteStart =
    Number(
      match[1],
    );

  const requestedByteEnd =
    Number(
      match[2],
    );

  if (
    !Number.isSafeInteger(
      fileSize,
    ) ||
    fileSize <= 0 ||
    !Number.isSafeInteger(
      byteStart,
    ) ||
    !Number.isSafeInteger(
      requestedByteEnd,
    ) ||
    byteStart >= fileSize ||
    requestedByteEnd <
      byteStart
  ) {
    return null;
  }

  const byteEnd =
    Math.min(
      requestedByteEnd,
      fileSize - 1,
    );

  if (
    byteStart %
      MEDIA_CHUNK_SIZE !==
    0
  ) {
    return null;
  }

  const endsAtChunkBoundary =
    (
      byteEnd + 1
    ) %
      MEDIA_CHUNK_SIZE ===
    0;

  const endsAtFileEnd =
    byteEnd ===
    fileSize - 1;

  if (
    !endsAtChunkBoundary &&
    !endsAtFileEnd
  ) {
    return null;
  }

  return {
    byteStart,
    byteEnd,
  };
}

export async function handleMediaRequest(
  request,
  networkFallback,
  apiBaseUrl =
    DEFAULT_API_BASE_URL,
  scheduleBackgroundTask =
    null,
) {
  const identity =
    parseMediaRoute(
      request,
    );

  if (!identity) {
    return networkFallback(
      request,
    );
  }

  const networkRequest =
    createNetworkMediaRequest(
      request,
      identity.trackId,
      apiBaseUrl,
    );

  const mediaRecord =
    await getMediaRecord(
      identity.trackId,
      identity.mediaVersion,
    );

  if (!mediaRecord) {
    return networkFallback(
      networkRequest,
    );
  }

  const rangeHeader =
    request.headers.get(
      "Range",
    );

  const openEndedRangeMatch =
    /^bytes=(\d+)-$/.exec(
      rangeHeader ?? "",
    );

  if (
    openEndedRangeMatch &&
    Number.isSafeInteger(
      mediaRecord.fileSize,
    ) &&
    mediaRecord.fileSize > 0
  ) {
    const byteStart =
      Number(
        openEndedRangeMatch[1],
      );

    if (
      Number.isSafeInteger(
        byteStart,
      ) &&
      byteStart >= 0 &&
      byteStart <
        mediaRecord.fileSize
    ) {
      return createMediaRangeStreamResponse({
        trackId:
          identity.trackId,

        mediaVersion:
          identity.mediaVersion,

        byteStart,

        byteEnd:
          mediaRecord.fileSize -
          1,

        fileSize:
          mediaRecord.fileSize,

        mimeType:
          mediaRecord.mimeType ??
          "application/octet-stream",

        networkWindowSize:
          MEDIA_NETWORK_WINDOW_SIZE,

        fetchChunk:
          async ({
            byteStart:
              chunkByteStart,
            byteEnd:
              chunkByteEnd,
          }) => {
            const headers =
              new Headers(
                networkRequest.headers,
              );

            headers.set(
              "Range",
              `bytes=${chunkByteStart}-${chunkByteEnd}`,
            );

            const chunkRequest =
              new Request(
                networkRequest,
                {
                  headers,
                },
              );

            return networkFallback(
              chunkRequest,
            );
          },
      });
    }
  }
  
  const response =
    await createCachedMediaRangeResponse({
      rangeHeader:
        request.headers.get(
          "Range",
        ),
      trackId:
        identity.trackId,
      mediaVersion:
        identity.mediaVersion,
      fileSize:
        mediaRecord.fileSize,
      mimeType:
        mediaRecord.mimeType,
    });

  if (response) {
    return response;
  }

  const networkResponse =
    await networkFallback(
      networkRequest,
    );

  const cacheableRange =
    getCacheableNetworkRange(
      request.headers.get(
        "Range",
      ),
      mediaRecord.fileSize,
    );

  if (
    cacheableRange &&
    networkResponse.status ===
      206 &&
    typeof scheduleBackgroundTask ===
      "function"
  ) {
    const cacheTask =
      cacheNetworkMediaResponse({
        response:
          networkResponse.clone(),
        trackId:
          identity.trackId,
        mediaVersion:
          identity.mediaVersion,
        byteStart:
          cacheableRange.byteStart,
        byteEnd:
          cacheableRange.byteEnd,
        fileSize:
          mediaRecord.fileSize,
      }).catch(
        () => 0,
      );

    scheduleBackgroundTask(
      cacheTask,
    );
  }

  return networkResponse;
}

const HTTP_IMAGE_CACHE_NAME = "hypersynced-http-images-v1";
const HTTP_IMAGE_CACHE_LIMIT = 300;
const HTTP_IMAGE_MAX_BYTES = 8 * 1024 * 1024;

function isCacheableSameOriginImage(request) {
  if (request.method !== "GET" || request.destination !== "image") return false;
  const url = new URL(request.url);
  if (typeof self !== "undefined" && url.origin !== self.location.origin) return false;
  if (url.pathname.includes("/catalog/tracks/") && url.pathname.endsWith("/artwork")) return false;
  return true;
}

async function cacheSameOriginImage(cache, request, response) {
  if (!response?.ok || response.type === "opaque") return;
  const length = Number(response.headers.get("Content-Length"));
  if (Number.isFinite(length) && length > HTTP_IMAGE_MAX_BYTES) return;
  await cache.put(request, response.clone());
  const keys = await cache.keys();
  if (keys.length > HTTP_IMAGE_CACHE_LIMIT) {
    await Promise.all(keys.slice(0, keys.length - HTTP_IMAGE_CACHE_LIMIT).map((key) => cache.delete(key)));
  }
}

async function handleSameOriginImageRequest(request, networkFallback, scheduleBackgroundTask) {
  if (!isCacheableSameOriginImage(request)) return networkFallback(request);
  const cache = await caches.open(HTTP_IMAGE_CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) {
    scheduleBackgroundTask(networkFallback(new Request(request, { cache: "no-cache" }))
      .then((response) => cacheSameOriginImage(cache, request, response))
      .catch(() => null));
    return cached;
  }
  const response = await networkFallback(request);
  await cacheSameOriginImage(cache, request, response).catch(() => {});
  return response;
}

const HTTP_ARTWORK_CACHE_LIMIT = 320;
const HTTP_ARTWORK_MAX_BYTES = 12 * 1024 * 1024;
// Cached catalog artwork is stable. Revalidating every cached image on every
// render creates a request storm that can starve search and playback APIs.
const HTTP_ARTWORK_REVALIDATE_INTERVAL_MS = 6 * 60 * 60 * 1000;
const HTTP_ARTWORK_RETRY_INTERVAL_MS = 30 * 1000;
const HTTP_ARTWORK_REFRESH_CONCURRENCY = 2;
const artworkRefreshAttempts = new Map();
const artworkRefreshQueue = [];
let activeArtworkRefreshes = 0;

function rememberArtworkRefresh(url, timestamp = Date.now()) {
  artworkRefreshAttempts.delete(url);
  artworkRefreshAttempts.set(url, timestamp);
  while (artworkRefreshAttempts.size > HTTP_ARTWORK_CACHE_LIMIT) {
    artworkRefreshAttempts.delete(artworkRefreshAttempts.keys().next().value);
  }
}

function shouldRefreshArtwork(url, cachedResponse) {
  const now = Date.now();
  const cachedTimestamp = Number(cachedResponse.headers.get("X-Hypersynced-Cached-At"));
  const responseTimestamp = Date.parse(cachedResponse.headers.get("Date") ?? "");
  const lastStoredAt = Number.isFinite(cachedTimestamp) && cachedTimestamp > 0
    ? cachedTimestamp
    : Number.isFinite(responseTimestamp)
      ? responseTimestamp
      : now;
  if (now - lastStoredAt < HTTP_ARTWORK_REVALIDATE_INTERVAL_MS) return false;

  const previous = artworkRefreshAttempts.get(url);
  if (previous !== undefined && now - previous < HTTP_ARTWORK_REVALIDATE_INTERVAL_MS) {
    return false;
  }
  rememberArtworkRefresh(url, now);
  return true;
}

function runArtworkRefresh(task) {
  return new Promise((resolve, reject) => {
    const start = () => {
      activeArtworkRefreshes += 1;
      Promise.resolve()
        .then(task)
        .then(
          (value) => {
            activeArtworkRefreshes -= 1;
            resolve(value);
            artworkRefreshQueue.shift()?.();
          },
          (error) => {
            activeArtworkRefreshes -= 1;
            reject(error);
            artworkRefreshQueue.shift()?.();
          },
        );
    };

    if (activeArtworkRefreshes < HTTP_ARTWORK_REFRESH_CONCURRENCY) start();
    else artworkRefreshQueue.push(start);
  });
}

function deferArtworkRefreshRetry(url) {
  rememberArtworkRefresh(
    url,
    Date.now() - HTTP_ARTWORK_REVALIDATE_INTERVAL_MS + HTTP_ARTWORK_RETRY_INTERVAL_MS,
  );
}

function isCatalogArtworkRequest(request) {
  if (request.method !== "GET") return false;
  const url = new URL(request.url);
  if (typeof self !== "undefined" && url.origin !== self.location.origin) return false;
  return /\/(?:api\/)?catalog\/tracks\/[^/]+\/artwork$/.test(url.pathname);
}

async function cacheArtworkResponse(request, response, notifyClient = false) {
  if (!response?.ok || response.type === "opaque") return;
  const previous = notifyClient ? await getArtworkCacheResponse(request) : null;
  const length = Number(response.headers.get("Content-Length"));
  if (Number.isFinite(length) && length > HTTP_ARTWORK_MAX_BYTES) return;
  await putArtworkCacheResponse(request, response, { maxBytes: HTTP_ARTWORK_MAX_BYTES });
  if (notifyClient && previous) {
    const oldTag = previous.headers.get("ETag");
    const newTag = response.headers.get("ETag");
    const oldModified = previous.headers.get("Last-Modified");
    const newModified = response.headers.get("Last-Modified");
    const changed = (oldTag && newTag && oldTag !== newTag) || (oldModified && newModified && oldModified !== newModified);
    if (changed && typeof self !== "undefined" && self.clients?.matchAll) {
      const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true }).catch(() => []);
      clients.forEach((client) => client.postMessage({ type: "HYPERSYNC_ARTWORK_REFRESHED", url: request.url }));
    }
  }
}

export async function handleCatalogArtworkRequest(request, networkFallback, scheduleBackgroundTask = null) {
  if (!isCatalogArtworkRequest(request)) return networkFallback(request);
  const cached = await getArtworkCacheResponse(request);
  const refreshRequest = new Request(request, { cache: "no-cache" });
  if (cached) {
    if (
      typeof scheduleBackgroundTask === "function" &&
      shouldRefreshArtwork(request.url, cached)
    ) {
      scheduleBackgroundTask(runArtworkRefresh(() =>
        networkFallback(refreshRequest)
          .then((response) => {
            if (!response?.ok) {
              deferArtworkRefreshRetry(request.url);
              return null;
            }
            rememberArtworkRefresh(request.url);
            return cacheArtworkResponse(request, response, true);
          })
          .catch(() => {
            deferArtworkRefreshRetry(request.url);
            return null;
          }),
      ));
    }
    return cached;
  }
  const response = await networkFallback(refreshRequest);
  if (response?.ok) rememberArtworkRefresh(request.url);
  else deferArtworkRefreshRetry(request.url);
  await cacheArtworkResponse(request, response).catch(() => {});
  return response;
}

export function registerMediaFetchHandler(
  scope,
  networkFallback,
) {
  scope.addEventListener(
    "fetch",
    (event) => {
      const identity =
        parseMediaRoute(
          event.request,
        );

      const artworkIdentity =
        parseArtworkRoute(
          event.request,
        );

      const sameOriginImage = isCacheableSameOriginImage(event.request);

      if (
        !identity &&
        !artworkIdentity &&
        !sameOriginImage
      ) {
        return;
      }

      const backgroundTasks =
        [];

      const now =
        Date.now();

      if (
        now - lastMediaCleanupAt >=
          MEDIA_CLEANUP_INTERVAL_MS
      ) {
        lastMediaCleanupAt =
          now;

        backgroundTasks.push(
          cleanupExpiredMedia(
            now,
          ).catch(
            () => 0,
          ),
        );
      }

      const scheduleTask =
        (
          task,
        ) => {
          backgroundTasks.push(
            task,
          );
        };

      const responsePromise =
        identity
          ? handleMediaRequest(
              event.request,
              networkFallback,
              DEFAULT_API_BASE_URL,
              scheduleTask,
            )
          : artworkIdentity
            ? handleArtworkRequest(
                event.request,
                networkFallback,
                DEFAULT_API_BASE_URL,
                scheduleTask,
              )
            : handleSameOriginImageRequest(
                  event.request,
                  networkFallback,
                  scheduleTask,
                );

      const lifetimePromise =
        responsePromise.then(
          async () => {
            await Promise.all(
              backgroundTasks,
            );
          },
        );

      event.respondWith(
        responsePromise,
      );

      event.waitUntil(
        lifetimePromise,
      );
    },
  );
}

globalThis.self?.addEventListener?.(
  "fetch",
  (event) => {
    const request =
      event.request;

    if (
      request.method !==
      "GET"
    ) {
      return;
    }

    const url =
      new URL(
        request.url,
      );

    /*
     * Only handle the frontend here.
     *
     * Media is already handled by the
     * existing HyperSync media handler.
     */
    if (
      url.origin !==
        self.location.origin ||
      url.pathname.startsWith(
        MEDIA_ROUTE_PREFIX,
      ) ||
      url.pathname.startsWith(
        ARTWORK_ROUTE_PREFIX,
      ) ||
      url.pathname.startsWith(
        "/api/",
      )
    ) {
      return;
    }


    /*
     * SPA navigation:
     *
     * Try the newest page while online.
     * If offline, return cached index.html.
     */
    if (
      request.mode ===
      "navigate"
    ) {
      event.respondWith(
        (
          async () => {
            // Cache storage is optional; a storage failure must not break online use.
            const cache = await caches.open(APP_SHELL_CACHE).catch(() => null);
            const controller = new AbortController();
            let timeoutId;
            const deadline = new Promise((_, reject) => {
              timeoutId = setTimeout(() => {
                controller.abort();
                reject(new Error("Navigation timed out."));
              }, NAVIGATION_NETWORK_TIMEOUT_MS);
            });
            const cachedShell = () => cache
              ? cache.match("/").catch(() => undefined)
              : Promise.resolve(undefined);

            try {
              // Aborting fetch alone does not settle a stalled preload promise.
              const response = await Promise.race([
                (async () => {
                  // Do not consume navigationPreload here: it can be a
                  // response already selected by an intermediary cache before
                  // this worker can apply its build identity. Fetch a
                  // build-scoped URL so every deployment gets its own document.
                  const documentUrl = new URL(request.url);
                  if (BUILD_MANIFEST?.revision) {
                    documentUrl.searchParams.set(
                      "__hypersync_build",
                      BUILD_MANIFEST.revision,
                    );
                  }
                  const document = await fetch(documentUrl.href, {
                    cache: "no-store",
                    credentials: "same-origin",
                    redirect: "follow",
                    signal: controller.signal,
                  });
                  if (!document.ok) return document;
                  const body = await readBoundedResponse(document, 1024 * 1024, { signal: controller.signal });
                  const headers = new Headers(document.headers);
                  headers.delete("Content-Encoding");
                  headers.set("Content-Length", String(body.byteLength));
                  return new Response(body, { status: document.status, statusText: document.statusText, headers });
                })(),
                deadline,
              ]);
              if (!response.ok) {
                return (await cachedShell()) ?? response;
              }
              if (cache) {
                // Never expose HTML from a new build until every required
                // hashed JS/CSS asset is available in its matching shell cache.
                // During rolling deploys, HTML and assets can briefly come from
                // different frontend instances. Keep serving the last complete
                // shell rather than handing the browser imports that will 404.
                try {
                  await precacheAppShell(response.clone());
                } catch (error) {
                  // Storage quota/private-mode failures do not mean the live
                  // deployment is incomplete. Keep the online response usable.
                  if (error?.cacheStorageFailure) return response;
                  return (await cachedShell()) ?? response;
                }
              }
              return response;
            } catch {
              return (await cachedShell()) ?? new Response(
                "HyperSynced is offline.",
                { status: 503, headers: { "Content-Type": "text/plain" } },
              );
            } finally {
              clearTimeout(timeoutId);
            }
          }
        )(),
      );

      return;
    }


    /*
     * Static frontend files.
     */
    if (
      [
        "script",
        "style",
        "font",
        "image",
        "manifest",
      ].includes(
        request.destination,
      )
    ) {
      event.respondWith(
        (
          async () => {
            const cache = await caches.open(APP_SHELL_CACHE).catch(() => null);
            const cached = await matchRetainedShellAsset(cache, request);
            if (cached) return cached;

            const response = await fetch(request);
            if (response.ok && cache) {
              await cache.put(request, response.clone()).catch(() => {});
            }

            return response;
          }
        )(),
      );
    }
  },
);

globalThis.self?.addEventListener?.(
  "push",
  (event) => {
    let payload = {};

    try {
      payload =
        event.data?.json?.() ??
        {};
    } catch {
      payload = {};
    }

    const username =
      String(
        payload.username ??
        "",
      ).trim();

    const title =
      String(
        payload.title ??
        "HyperSynced",
      );

    const body =
      String(
        payload.body ??
        "You have a new notification.",
      );

    event.waitUntil(
      self.registration
        .showNotification(
          title,
          {
            body,
            icon:
              "/icon-192.png",
            badge:
              "/icon-192.png",
            tag:
              username
                ? (
                    "hypersync-message-" +
                    username
                  )
                : "hypersync-notification",
            renotify:
              true,
            data: {
              username,
              url:
                String(
                  payload.url ??
                  "/",
                ),
            },
          },
        ),
    );
  },
);


globalThis.self?.addEventListener?.(
  "notificationclick",
  (event) => {
    event.notification
      ?.close?.();

    const username =
      String(
        event.notification
          ?.data
          ?.username ??
        "",
      ).trim();

    const requestedUrl =
      new URL(
        String(
          event.notification
            ?.data
            ?.url ??
          "/",
        ),
        self.location.origin,
      );

    const targetUrl =
      requestedUrl.origin ===
        self.location.origin
        ? requestedUrl
        : new URL(
            "/",
            self.location.origin,
          );

    event.waitUntil(
      (
        async () => {
          const windows =
            await self.clients
              .matchAll({
                type:
                  "window",
                includeUncontrolled:
                  true,
              });

          for (
            const client
            of windows
          ) {
            if (
              new URL(
                client.url,
              ).origin !==
              self.location.origin
            ) {
              continue;
            }

            await client.focus();

            client.postMessage({
              type:
                "HYPERSYNC_OPEN_MESSAGE",
              username,
            });

            return;
          }

          await self.clients
            .openWindow(
              targetUrl.href,
            );
        }
      )(),
    );
  },
);


globalThis.self?.addEventListener?.(
  "message",
  (event) => {
    if (event.data?.type === "HYPERSYNC_ARTWORK_SOURCES") {
      rememberArtworkSources(event.data.sources);
    }
  },
);

if (
  typeof globalThis.self !==
    "undefined" &&
  typeof globalThis.self
    .addEventListener ===
    "function"
) {
  registerMediaFetchHandler(
    globalThis.self,
    (request) =>
      fetch(
        request,
      ),
  );
}
