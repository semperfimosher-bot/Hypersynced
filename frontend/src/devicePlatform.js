const DEFAULT_ENVIRONMENT = {
  userAgent: "",
  platform: "",
  maxTouchPoints: 0,
};

export function detectDevicePlatform(environment = {}) {
  const source = {
    ...DEFAULT_ENVIRONMENT,
    ...(environment ?? {}),
  };
  const userAgent = String(source.userAgent ?? "");
  const platform = String(source.platform ?? "");
  const touchPoints = Number(source.maxTouchPoints ?? 0);

  const android =
    /Android/i.test(userAgent) ||
    /^Android$/i.test(platform);

  const ios =
    /iPad|iPhone|iPod/i.test(userAgent) ||
    (/MacIntel/i.test(platform) && touchPoints > 1);

  if (android) return "android";
  if (ios) return "ios";
  if (/Mobi|Mobile/i.test(userAgent)) return "mobile";
  return "desktop";
}

export function getDevicePlatform() {
  if (typeof navigator === "undefined") return "desktop";
  return detectDevicePlatform({
    userAgent: navigator.userAgent,
    platform: navigator.userAgentData?.platform ?? navigator.platform,
    maxTouchPoints: navigator.maxTouchPoints,
  });
}
