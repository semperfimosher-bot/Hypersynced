import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const dist = fileURLToPath(new URL("../dist/", import.meta.url));
const manifest = JSON.parse(
  await readFile(resolve(dist, "app-shell-manifest.json"), "utf8"),
);
const html = await readFile(resolve(dist, "index.html"), "utf8");
const worker = await readFile(resolve(dist, "sw.js"), "utf8");
const nginx = await readFile(resolve(dist, "../nginx.conf"), "utf8");

assert.ok(
  html.includes(manifest.revision) && worker.includes(manifest.revision),
  "HTML and service worker must share the same build identity",
);

assert.match(
  worker,
  /__hypersync_build/,
  "Service-worker document requests must use a build-specific cache key",
);
assert.match(
  worker,
  /cache:\s*[^,}]*no-store/,
  "Service-worker document requests must bypass the browser HTTP cache",
);
assert.doesNotMatch(
  worker,
  /event\.preloadResponse/,
  "Navigation must not consume a potentially stale preloaded HTML response",
);

assert.match(
  nginx,
  /location = \/\s*\{[\s\S]*?no-cache, no-store, must-revalidate[\s\S]*?\}/,
  "The root app document must not be cached across deployments",
);
assert.match(
  nginx,
  /location = \/index\.html\s*\{[\s\S]*?no-cache, no-store, must-revalidate[\s\S]*?\}/,
  "index.html must not be cached across deployments",
);
assert.match(
  nginx,
  /location @missing_asset\s*\{[\s\S]*?no-store, no-cache, must-revalidate[\s\S]*?return 404;/,
  "Missing hashed assets must return an explicitly non-cacheable 404",
);

for (const path of manifest.assets) {
  assert.ok(
    path.startsWith("/assets/") && !path.includes(".."),
    `Unsafe app-shell asset path: ${path}`,
  );
  await stat(resolve(dist, `.${path}`));
}

const initialScripts = [
  ...new Set(
    [...html.matchAll(/(?:src|href)="(\/assets\/[^"\s]+\.js)"/g)]
      .map((match) => match[1]),
  ),
];
let initialScriptBytes = 0;
for (const path of initialScripts) {
  initialScriptBytes += (await stat(resolve(dist, `.${path}`))).size;
}

// Leave modest headroom for generated/runtime changes while keeping the initial JS payload bounded.
// Keep the app shell below 410 KB while allowing small generated-chunk shifts.
const maxInitialScriptBytes = 410_000;
assert.ok(
  initialScriptBytes < maxInitialScriptBytes,
  `Initial scripts ${initialScriptBytes} bytes exceed the ${maxInitialScriptBytes}-byte budget`,
);
assert.ok(
  manifest.assets.some((path) => /\/SearchPage-[^/]+\.js$/.test(path)),
  "Deferred search-page code must be included in the offline asset inventory",
);

console.log(
  JSON.stringify({
    revision: manifest.revision,
    initialScriptBytes,
    maxInitialScriptBytes,
    codeAndStyleAssets: manifest.assets.length,
  }),
);
