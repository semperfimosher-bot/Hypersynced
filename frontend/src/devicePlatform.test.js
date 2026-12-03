import test from "node:test";
import assert from "node:assert/strict";
import { detectDevicePlatform } from "./devicePlatform.js";

test("detects Android devices", () => {
  assert.equal(detectDevicePlatform({
    userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36",
    platform: "Linux armv8l",
  }), "android");
});

test("detects iPhone and iPad devices", () => {
  assert.equal(detectDevicePlatform({
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)",
    platform: "iPhone",
  }), "ios");
  assert.equal(detectDevicePlatform({
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15",
    platform: "MacIntel",
    maxTouchPoints: 5,
  }), "ios");
});

test("keeps desktop browsers on the browser path", () => {
  assert.equal(detectDevicePlatform({
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120",
    platform: "Win32",
  }), "desktop");
});
