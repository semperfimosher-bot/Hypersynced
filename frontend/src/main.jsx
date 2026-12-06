import { StrictMode, Suspense, lazy } from "react";
import { createRoot } from "react-dom/client";

import App from "./App.jsx";
const LandingPage = lazy(() => import("./components/entry/LandingPage.jsx"));
import PageErrorBoundary from
  "./components/ui/PageErrorBoundary.jsx";
import {
  syncGlobalResetState,
} from "./globalResetSync.js";
import {
  clearDevelopmentServiceWorkerState,
  registerHyperSyncServiceWorker,
} from "./serviceWorkerRegistration.js";

import {
  initializePwaInstall,
} from "./pwaInstall.js";
import "./styles.css";
import "./components/entry/LandingPage.css";

initializePwaInstall();

// A tab can remain open across a frontend deployment. Its already-loaded
// module graph may later request a lazy chunk that no longer exists in the
// deployed image. First reload against the current HTML. If the same failure
// survives that reload, bypass the service worker and remove only app-shell
// caches (never offline media) before one final reload.
if (import.meta.env.PROD) {
  const buildRevision = document
    .querySelector('meta[name="hypersync-build"]')
    ?.getAttribute("content") ?? "unknown";
  const recoveryKey = `hypersync:chunk-recovery:${buildRevision}`;

  window.addEventListener("vite:preloadError", (event) => {
    let attempts = 0;
    try {
      attempts = Number(globalThis.sessionStorage?.getItem(recoveryKey)) || 0;
      if (attempts >= 2) return;
      globalThis.sessionStorage?.setItem(recoveryKey, String(attempts + 1));
    } catch {
      // If storage is blocked, leave the original import error visible rather
      // than risk an automatic reload loop.
      return;
    }

    event.preventDefault();
    if (attempts === 0) {
      window.location.reload();
      return;
    }

    void (async () => {
      const registrations = await navigator.serviceWorker?.getRegistrations?.() ?? [];
      await Promise.allSettled(registrations.map((registration) => registration.unregister()));
      const cacheKeys = await caches?.keys?.() ?? [];
      await Promise.allSettled(
        cacheKeys
          .filter((key) => key.startsWith("hypersync-app-shell-"))
          .map((key) => caches.delete(key)),
      );
      window.location.reload();
    })().catch(() => {
      // Do not loop if browser cache APIs are unavailable.
      window.location.reload();
    });
  });
}

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("HyperSync could not find the #root element.");
}

const query = new URLSearchParams(window.location.search);
const hashQuery = new URLSearchParams(
  window.location.hash.startsWith("#?")
    ? window.location.hash.slice(2)
    : "",
);
const isApplicationRoute =
  window.location.pathname === "/app" ||
  window.location.pathname.startsWith("/app/") ||
  window.location.pathname === "/reset-password" ||
  query.has("reset_token") ||
  query.get("view") === "messages" ||
  (hashQuery.has("recovery_identifier") && hashQuery.has("recovery_code"));

createRoot(rootElement).render(
  <StrictMode>
    <PageErrorBoundary scope={isApplicationRoute ? "app" : "entry"}>
      {isApplicationRoute ? <App /> : (
        <Suspense fallback={null}>
          <LandingPage />
        </Suspense>
      )}
    </PageErrorBoundary>
  </StrictMode>,
);

let resetSyncInFlight =
  null;


function syncResetAndReload() {
  if (resetSyncInFlight) {
    return resetSyncInFlight;
  }

  resetSyncInFlight =
    syncGlobalResetState()
      .then(
        (result) => {
          if (
            result
              ?.resetApplied
          ) {
            window.location.replace(
              "/app",
            );
          }

          return result;
        },
      )
      .catch(
        () => null,
      )
      .finally(
        () => {
          resetSyncInFlight =
            null;
        },
      );

  return resetSyncInFlight;
}


void syncResetAndReload();


window.addEventListener(
  "online",
  () => {
    void syncResetAndReload();
  },
);


if (import.meta.env.DEV) {
  /*
   * A production/preview service worker can survive on the
   * same localhost origin and serve an old Vite client. Vite
   * 8 rejects that client's stale WebSocket token with HTTP
   * 400, and cached HTML/modules can point at files that no
   * longer exist (which leaves the app looking blank).
   *
   * Clear only service workers and app-shell caches. If
   * anything was removed, reload once so the browser fetches
   * the current Vite entry point without the stale worker.
   * The session flag prevents reload loops.
   *
   * Keep offline media databases intact.
   */
  void clearDevelopmentServiceWorkerState()
    .then((result) => {
      const cleared =
        (result?.registrationsCleared ?? 0) > 0 ||
        (result?.appShellCachesCleared ?? 0) > 0;

      const reloadKey =
        "hypersync:dev-service-worker-reload";

      let alreadyReloaded = false;

      try {
        alreadyReloaded =
          globalThis.sessionStorage
            ?.getItem(reloadKey) === "1";
      } catch {
        // If storage is blocked, avoid a forced reload loop.
        return;
      }

      if (cleared && !alreadyReloaded) {
        try {
          globalThis.sessionStorage
            ?.setItem(reloadKey, "1");
        } catch {
          return;
        }

        window.location.reload();
        return;
      }

      if (alreadyReloaded && !cleared) {
        try {
          globalThis.sessionStorage
            ?.removeItem(reloadKey);
        } catch {
          // The app still works if cleanup is unavailable.
        }
      }
    })
    .catch((error) => {
      console.warn(
        "Unable to clear stale development service-worker state.",
        error,
      );
    });
} else if (import.meta.env.PROD) {
  const registerAppWorker =
    () => {
      void registerHyperSyncServiceWorker()
        .then(
          (registration) => {
            void registration
              ?.update?.();
          },
        )
        .catch(
          (error) => {
            console.error(
              "HyperSync service worker registration failed.",
              error,
            );
          },
        );
    };

  /*
   * Register immediately so Chromium can
   * evaluate installability without waiting
   * for every image/font to finish loading.
   */
  registerAppWorker();

  window.addEventListener(
    "online",
    registerAppWorker,
  );
}
