/**
 * inapp-escape
 *
 * Opens a URL in the device's real browser from inside an in-app browser (IAB).
 * Works in Instagram, Facebook, TikTok, Threads, Snapchat, Twitter/X on iOS and Android.
 *
 * How it was discovered:
 *   Reverse-engineered from viewmy.link and bouncy.ai by inspecting their JS bundles.
 *   Those services open Safari from Instagram IAB using instagram://extbrowser/?url=
 *   — a private URL scheme registered by the Instagram iOS app.
 *
 * Usage:
 *   import { escape } from "inapp-escape";
 *   escape("https://example.com");
 *
 *   // Or with callbacks:
 *   escape("https://example.com", {
 *     onSuccess: (platform) => console.log("opened via", platform),
 *     onFallback: () => showManualInstructions(),
 *   });
 */

/* ─────────────────────────────────────────────────────────────────────────
   ENVIRONMENT DETECTION
───────────────────────────────────────────────────────────────────────── */

/**
 * Detects the current browser/app environment from the User-Agent string.
 * Called at runtime in the browser — never on the server.
 */
export function detect() {
  if (typeof navigator === "undefined") {
    return {
      ua: "", isAndroid: false, isIOS: false,
      isInstagram: false, isThreads: false,
      isFacebook: false, isTikTok: false,
      isTwitter: false, isSnapchat: false,
      isInApp: false,
    };
  }

  const ua = navigator.userAgent || "";

  const isAndroid   = /Android/i.test(ua);
  const isIOS       = /iPhone|iPad|iPod/i.test(ua);
  const isInstagram = /Instagram/i.test(ua);
  const isThreads   = /Barcelona/i.test(ua);      // Threads iOS uses "Barcelona" in UA
  const isFacebook  = /FBAN|FBAV|FB_IAB/i.test(ua);
  const isTikTok    = /Musical\.ly|TikTok/i.test(ua);
  const isTwitter   = /Twitter/i.test(ua);
  const isSnapchat  = /Snapchat/i.test(ua);

  const isInApp = isInstagram || isThreads || isFacebook ||
                  isTikTok || isTwitter || isSnapchat ||
                  /LinkedInApp/i.test(ua);

  return {
    ua, isAndroid, isIOS,
    isInstagram, isThreads, isFacebook,
    isTikTok, isTwitter, isSnapchat,
    isInApp,
  };
}

/* ─────────────────────────────────────────────────────────────────────────
   PLATFORM-SPECIFIC STRATEGIES
───────────────────────────────────────────────────────────────────────── */

/**
 * iOS Instagram → Safari
 *
 * Instagram iOS app registers the private URL scheme "instagram://".
 * The sub-path "extbrowser/?url=" tells the app to close the IAB
 * and open the given URL in Safari — without any user interaction.
 *
 * Discovered by: inspecting the JS bundle of viewmy.link and bouncy.ai.
 * Both services use this exact scheme. It has been stable across
 * Instagram app versions for several years.
 */
function tryInstagramIOS(url) {
  window.location.replace(
    "instagram://extbrowser/?url=" + encodeURIComponent(url)
  );
  return "instagram-ios";
}

/**
 * iOS Threads → Safari
 *
 * Threads (Meta's Twitter alternative) was built on the same codebase
 * as Instagram. Its iOS app registers the scheme "barcelona://"
 * (Threads' internal codename was "Project Barcelona").
 * Same extbrowser mechanism as Instagram.
 */
function tryThreadsIOS(url) {
  window.location.replace(
    "barcelona://extbrowser/?url=" + encodeURIComponent(url)
  );
  return "threads-ios";
}

/**
 * Android in-app browsers → Chrome
 *
 * Android's intent:// URL scheme is a public API that lets a web page
 * ask the Android OS to open a URL in a specific app.
 *
 * Breakdown of the intent URL:
 *   intent://HOST/PATH        — the HTTPS URL we want to open (without scheme)
 *   #Intent;                  — start of intent parameters
 *   scheme=https;             — tell Chrome the original scheme was https
 *   action=android.intent.action.VIEW;  — standard "open this" intent
 *   package=com.android.chrome;         — specifically request Chrome
 *   end                       — end of intent parameters
 *
 * The setTimeout fallback kicks in if Chrome isn't installed —
 * it falls back to a direct window.location which Android will
 * handle with the default browser.
 */
function tryAndroidIAB(url) {
  const bare = url.replace(/^https?:\/\//, "");
  window.location.href =
    `intent://${bare}#Intent;scheme=https;action=android.intent.action.VIEW;package=com.android.chrome;end`;

  // Fallback if Chrome not installed: after 700ms, try direct navigation
  setTimeout(() => {
    window.location.href = url;
  }, 700);

  return "android-intent";
}

/**
 * Normal browser (not in-app)
 *
 * window.open() in a normal browser opens a new tab.
 * If the popup is blocked (some browsers block it without user gesture),
 * fall back to window.location.href which navigates the current tab.
 */
function tryNormalBrowser(url) {
  const win = window.open(url, "_blank", "noopener,noreferrer");
  if (!win || win.closed) {
    window.location.href = url;
  }
  return "normal-browser";
}

/* ─────────────────────────────────────────────────────────────────────────
   MAIN FUNCTION
───────────────────────────────────────────────────────────────────────── */

/**
 * Escape the in-app browser and open `url` in the device's real browser.
 *
 * @param {string} url - The URL to open. Pass your own server-side redirect
 *   URL (e.g. /api/go) rather than the final destination to keep the
 *   destination out of client-side code.
 *
 * @param {object} [options]
 * @param {function} [options.onSuccess] - Called when a redirect was attempted.
 *   Receives the platform string: "instagram-ios" | "threads-ios" |
 *   "android-intent" | "normal-browser"
 * @param {function} [options.onFallback] - Called when no programmatic method
 *   is available (Facebook iOS, some TikTok versions). You should show
 *   manual instructions: "tap ··· → Open in Safari".
 *
 * @returns {boolean} true if a redirect was attempted, false if fallback shown.
 */
export function escape(url, options = {}) {
  const { onSuccess, onFallback } = options;
  const env = detect();

  let platform = null;

  // ── iOS strategies ────────────────────────────────────────────────────
  if (env.isIOS) {
    if (env.isInstagram) {
      platform = tryInstagramIOS(url);
    } else if (env.isThreads) {
      platform = tryThreadsIOS(url);
    }
    // Facebook iOS: no known programmatic scheme
    // TikTok iOS: no reliable scheme
    // → fall through to fallback
  }

  // ── Android strategy ──────────────────────────────────────────────────
  else if (env.isAndroid && env.isInApp) {
    platform = tryAndroidIAB(url);
  }

  // ── Normal browser ────────────────────────────────────────────────────
  else if (!env.isInApp) {
    platform = tryNormalBrowser(url);
  }

  if (platform) {
    onSuccess && onSuccess(platform);
    return true;
  }

  // ── Fallback ──────────────────────────────────────────────────────────
  // Facebook iOS, TikTok iOS, LinkedIn iOS, unknown in-app browsers
  onFallback && onFallback(env);
  return false;
}

/* ─────────────────────────────────────────────────────────────────────────
   SUPPORT TABLE (exported for documentation / debugging)
───────────────────────────────────────────────────────────────────────── */

export const SUPPORT = {
  "iOS Instagram":  { method: "instagram://extbrowser/?url=", result: "Safari opens, no user action" },
  "iOS Threads":    { method: "barcelona://extbrowser/?url=", result: "Safari opens, no user action" },
  "iOS Facebook":   { method: "none",                         result: "Show manual instructions" },
  "iOS TikTok":     { method: "none",                         result: "Show manual instructions" },
  "Android (all IAB)": { method: "intent:// + Chrome package", result: "'Leaving app' dialog → Chrome" },
  "Normal browser": { method: "window.open(_blank)",           result: "New tab" },
};

/* ─────────────────────────────────────────────────────────────────────────
   UMD / browser global export (when loaded via <script> tag)
───────────────────────────────────────────────────────────────────────── */
if (typeof window !== "undefined") {
  window.IAppEscape = { escape, detect, SUPPORT };
}
