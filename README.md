# inapp-escape

Open any URL in the real browser (Safari / Chrome) from inside an in-app browser.

Works in: **Instagram**, **Facebook**, **TikTok**, **Threads**, **Snapchat**, **Twitter/X** — on iOS and Android.

---

## The Problem

When someone taps a link in Instagram, Facebook, or TikTok, it doesn't open in Safari or Chrome. It opens inside the app's own built-in browser — the in-app browser (IAB). 

This is a problem for:
- **OnlyFans / adult platforms** — they require authentication that breaks in IAB
- **Payment pages** — Stripe, PayPal often block IAB
- **OAuth flows** — Google/Apple login fails inside IAB
- **App installs** — App Store deep links don't work properly in IAB
- **Any page** that requires the real browser

---

## How It Works

Different platforms require different techniques. This library uses the right one automatically.

### iOS Instagram → Safari (no user interaction needed)

Instagram's iOS app registers a private URL scheme: `instagram://`

The sub-path `extbrowser/?url=` tells the Instagram app to:
1. Close the in-app browser
2. Open the given URL in Safari directly

```
window.location.replace("instagram://extbrowser/?url=" + encodeURIComponent(targetUrl))
```

**How this was discovered:** Reverse-engineered from [viewmy.link](https://viewmy.link) and [bouncy.ai](https://bouncy.ai) by inspecting their JavaScript bundles. Both services use this exact scheme to open Safari from Instagram's IAB. The scheme has been stable across Instagram app versions for several years.

### iOS Threads → Safari (no user interaction needed)

Threads (Meta's Twitter alternative) was developed internally under the codename "Project Barcelona". Its iOS app registers the scheme `barcelona://` and uses the same `extbrowser` mechanism as Instagram.

```
window.location.replace("barcelona://extbrowser/?url=" + encodeURIComponent(targetUrl))
```

### Android (all in-app browsers) → Chrome

Android's public `intent://` URL scheme lets a web page ask the Android OS to open a URL in a specific app.

```
intent://HOST/PATH#Intent;scheme=https;action=android.intent.action.VIEW;package=com.android.chrome;end
```

Breaking this down:
- `intent://HOST/PATH` — the destination URL (without `https://`)
- `scheme=https` — the actual protocol to use
- `action=android.intent.action.VIEW` — standard Android "view this content" action
- `package=com.android.chrome` — specifically request Chrome as the handler
- `end` — closes the intent parameters

The OS shows a dialog: *"You're leaving [App Name]"* → user taps **Continue** → Chrome opens.

A 700ms timeout fallback handles devices where Chrome isn't installed, falling back to `window.location.href` (which the default browser handles).

### Normal browser (not in-app)

Standard `window.open(url, "_blank")` with a popup-blocked fallback to `window.location.href`.

### Facebook iOS, TikTok iOS — no programmatic solution

Facebook iOS and some TikTok versions don't have a registered URL scheme for external browser opening. The only solution is manual instructions: show the user how to tap `···` → "Open in Safari".

---

## Platform Support

| Platform | OS | Method | User action required |
|----------|----|--------|----------------------|
| Instagram | iOS | `instagram://extbrowser/?url=` | ❌ None — Safari opens automatically |
| Threads | iOS | `barcelona://extbrowser/?url=` | ❌ None — Safari opens automatically |
| Facebook | iOS | ❌ No scheme | ✅ Manual: tap ··· → Open in Safari |
| TikTok | iOS | ❌ No reliable scheme | ✅ Manual: tap ··· → Open in Safari |
| Instagram | Android | `intent://` | ✅ "Leaving app" dialog → Continue |
| Facebook | Android | `intent://` | ✅ "Leaving app" dialog → Continue |
| TikTok | Android | `intent://` | ✅ "Leaving app" dialog → Continue |
| All others | Android | `intent://` | ✅ "Leaving app" dialog → Continue |
| Any | Desktop | `window.open` | ❌ None — new tab opens |

---

## Installation

### npm
```bash
npm install inapp-escape
```

### CDN (no build step)
```html
<script src="https://cdn.jsdelivr.net/npm/inapp-escape/src/index.js" type="module"></script>
```

### Direct copy
Copy `src/index.js` into your project.

---

## Usage

### Basic
```js
import { escape } from "inapp-escape";

escape("https://example.com");
```

### With callbacks
```js
import { escape } from "inapp-escape";

escape("https://example.com", {
  onSuccess: (platform) => {
    console.log("Redirected via:", platform);
    // platform: "instagram-ios" | "threads-ios" | "android-intent" | "normal-browser"
  },
  onFallback: () => {
    // Facebook iOS, TikTok iOS — show manual instructions
    document.getElementById("instructions-overlay").style.display = "flex";
  },
});
```

### Detect environment only
```js
import { detect } from "inapp-escape";

const env = detect();
// {
//   isIOS: true,
//   isInstagram: true,
//   isInApp: true,
//   isAndroid: false,
//   isThreads: false,
//   isFacebook: false,
//   isTikTok: false,
//   ...
// }
```

### Via script tag (no module bundler)
```html
<script src="inapp-escape/src/index.js" type="module"></script>
<script type="module">
  IAppEscape.escape("https://example.com", {
    onFallback: () => showInstructions()
  });
</script>
```

---

## Security: hide your destination URL

**Don't pass your final URL directly to `escape()` if you want to keep it private.**

Instead, point it to a server-side redirect endpoint (`/api/go`). The server checks the request — real browser gets the real URL, bots get a decoy.

```js
// ❌ Bad — final URL visible in JS bundle
escape("https://onlyfans.com/yourprofile");

// ✅ Good — server-side redirect, final URL never in client code
escape(window.location.origin + "/api/go");
```

See the [server-side redirect guide](#server-side-redirect) below.

---

## Server-side redirect (Next.js / Edge)

Keep the destination URL in a server-side environment variable. The client only ever calls `/api/go`.

```js
// app/api/go/route.js (Next.js App Router)
import { NextResponse } from "next/server";
export const runtime = "edge";

const BOT_UA = [
  /facebookexternalhit/i, /meta-externalagent/i, /googlebot/i,
  /python-requests/i, /curl\//i, /headlesschrome/i,
  // ... full list in src/bot-ua.js
];

export async function GET(request) {
  const ua = request.headers.get("user-agent") || "";
  const isBot = !ua || BOT_UA.some(p => p.test(ua));

  if (isBot) {
    // Show bots a decoy page instead of the real destination
    return NextResponse.redirect("https://www.instagram.com/yourusername", { status: 302 });
  }

  return NextResponse.redirect(process.env.DESTINATION_URL, {
    status: 302,
    headers: { "Referrer-Policy": "no-referrer" },
  });
}
```

Set the env var:
```bash
# Vercel
vercel env add DESTINATION_URL production

# Cloudflare
wrangler pages secret put DESTINATION_URL
```

---

## The 2-click pattern (age gate)

For adult platforms, add a confirmation click before the redirect. This also prevents bots from accidentally triggering the redirect (bots don't click buttons).

```js
import { escape } from "inapp-escape";
import { useState } from "react";

function CTAButton() {
  const [confirmed, setConfirmed] = useState(false);

  function handleClick() {
    if (!confirmed) {
      setConfirmed(true);    // first click: show confirmation
      return;
    }
    // second click: redirect
    escape(window.location.origin + "/api/go", {
      onFallback: () => setShowInstructions(true),
    });
  }

  return (
    <button onClick={handleClick}>
      {confirmed ? "I confirm I'm an adult — Continue" : "See more"}
    </button>
  );
}
```

---

## API

### `escape(url, options?)`

Attempts to open `url` in the real browser. Returns `true` if a redirect was attempted, `false` if the fallback was triggered.

| Parameter | Type | Description |
|-----------|------|-------------|
| `url` | `string` | URL to open |
| `options.onSuccess` | `(platform: string) => void` | Called when redirect attempted |
| `options.onFallback` | `(env: object) => void` | Called when no programmatic method available |

### `detect()`

Returns an object describing the current environment:

```ts
{
  ua: string
  isIOS: boolean
  isAndroid: boolean
  isInstagram: boolean
  isThreads: boolean
  isFacebook: boolean
  isTikTok: boolean
  isTwitter: boolean
  isSnapchat: boolean
  isInApp: boolean   // any in-app browser
}
```

### `SUPPORT`

Static object describing what happens on each platform. Useful for building a compatibility table.

---

## Why these schemes work

### instagram://extbrowser/
iOS apps declare URL schemes in their `Info.plist`. When you navigate to `instagram://anything`, iOS checks which app handles the `instagram` scheme and routes the navigation to that app. Instagram's app handles `extbrowser/?url=` by extracting the URL, closing the WebView (IAB), and opening Safari with that URL via `UIApplication.shared.open(url)`.

This scheme is **private** (not documented by Meta) but has been stable for years. It was discovered by analyzing the behavior of link-in-bio services that successfully open Safari from Instagram.

### barcelona://extbrowser/
Identical mechanism. "Barcelona" was the internal project name for Threads. The app binary still uses this scheme.

### intent://
[Android's intent URL scheme](https://developer.chrome.com/docs/android/intents) is a documented, public API. Chrome on Android handles intent URLs by parsing them and launching the appropriate Android Intent. The `package=com.android.chrome` parameter ensures the intent is handled by Chrome specifically.

---

## License

MIT
