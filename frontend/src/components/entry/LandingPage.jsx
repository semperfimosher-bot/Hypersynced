import { useEffect, useState } from "react";
import Icon from "../ui/Icon.jsx";
import { getDevicePlatform } from "../../devicePlatform.js";
import {
  getPwaInstallState,
  subscribePwaInstall,
} from "../../pwaInstall.js";

const ANDROID_APK_URL = String(
  import.meta.env.VITE_ANDROID_APK_URL ?? "",
).trim();

function openBrowserApp(params = {}) {
  const query = new URLSearchParams(params);
  const suffix = query.toString();
  window.location.assign(`/app${suffix ? `?${suffix}` : ""}`);
}

export default function LandingPage() {
  const [platform] = useState(() => getDevicePlatform());
  const [installState, setInstallState] = useState(() => getPwaInstallState());

  useEffect(() => subscribePwaInstall(setInstallState), []);

  const isAndroid = platform === "android";
  const isIos = platform === "ios";

  return (
    <main className="hs-entry-page">
      <div className="hs-entry-artwork" aria-hidden="true" />
      <div className="hs-entry-grain" aria-hidden="true" />
      <header className="hs-entry-header">
        <a className="hs-entry-brand" href="/" aria-label="HyperSynced home">
          <img src="/icon-192.png" alt="" />
          <span>HyperSynced</span>
        </a>
        <span className="hs-entry-header-note">A world of music, connected</span>
      </header>

      <section className="hs-entry-main" aria-labelledby="hs-entry-title">
        <div className="hs-entry-eyebrow">
          <span />
          YOUR MUSIC, YOUR WORLD
          <span />
        </div>
        <h1 id="hs-entry-title">
          Find your place
          <em> in the music.</em>
        </h1>
        <p className="hs-entry-description">
          Discover new sounds, build your own library, and take every
          playlist with you.
        </p>

        <div className="hs-entry-account-actions">
          <button
            className="hs-entry-button hs-entry-button--primary"
            type="button"
            onClick={() => openBrowserApp({ auth: "signin", entry: "welcome" })}
          >
            Sign in
          </button>
          <button
            className="hs-entry-button hs-entry-button--secondary"
            type="button"
            onClick={() => openBrowserApp({ auth: "create", entry: "welcome" })}
          >
            Create account
          </button>
          <button
            className="hs-entry-guest"
            type="button"
            onClick={() => openBrowserApp({ guest: "1", entry: "welcome" })}
          >
            Continue as guest <Icon name="chevron" size={16} />
          </button>
        </div>

        <div className="hs-entry-divider"><span>OR CHOOSE HOW TO LISTEN</span></div>

        <div className="hs-entry-platform-actions">
          <button
            className="hs-entry-platform-card"
            type="button"
            onClick={() => openBrowserApp({ entry: "browser" })}
          >
            <span className="hs-entry-platform-icon"><Icon name="devices" size={21} /></span>
            <span className="hs-entry-platform-copy">
              <strong>Use in browser</strong>
              <small>Open the full HyperSynced experience</small>
            </span>
            <Icon name="link" size={18} />
          </button>

          {isAndroid ? (
            ANDROID_APK_URL ? (
              <a
                className="hs-entry-platform-card"
                href={ANDROID_APK_URL}
                download
              >
                <span className="hs-entry-platform-icon"><Icon name="phone" size={21} /></span>
                <span className="hs-entry-platform-copy">
                  <strong>Download Android app</strong>
                  <small>Official HyperSynced APK</small>
                </span>
                <Icon name="download" size={18} />
              </a>
            ) : (
              <div className="hs-entry-platform-card hs-entry-platform-card--unavailable" aria-disabled="true">
                <span className="hs-entry-platform-icon"><Icon name="phone" size={21} /></span>
                <span className="hs-entry-platform-copy">
                  <strong>Android app is in development</strong>
                  <small>The signed APK will appear here when the native app is ready</small>
                </span>
                <Icon name="pin" size={18} />
              </div>
            )
          ) : (
            <button
              className="hs-entry-platform-card"
              type="button"
              onClick={() => openBrowserApp({ guest: "1", install: "1", entry: "pwa" })}
            >
              <span className="hs-entry-platform-icon"><Icon name={isIos ? "phone" : "download"} size={21} /></span>
              <span className="hs-entry-platform-copy">
                <strong>{isIos ? "Add to Home Screen" : "Install web app"}</strong>
                <small>{isIos ? "Use Safari's Share menu, then Add to Home Screen" : "Install HyperSynced for a quick app-like launch"}</small>
              </span>
              <Icon name="link" size={18} />
            </button>
          )}
        </div>

        <p className="hs-entry-platform-note">
          {isAndroid
            ? "Android device detected"
            : isIos
              ? "Works on iPhone and iPad · Add to Home Screen is supported"
              : "Works on desktop, tablets and mobile browsers"}
          {installState.installed ? " · Web app already installed" : ""}
        </p>
      </section>

      <footer className="hs-entry-footer">
        <span>HYPERSYNCED</span>
        <span>Discover · Collect · Listen</span>
        <span>© {new Date().getFullYear()} HyperSynced</span>
      </footer>
    </main>
  );
}
