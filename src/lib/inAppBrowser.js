// Embedded-browser detection. A link tapped inside Instagram, Facebook,
// TikTok and friends opens in the app's own webview, and Google refuses
// OAuth there ("disallowed_useragent") — so the login page leads with the
// email code in those and points Google users at the phone's real browser.
//
// User-agent sniffing is the only signal there is; the patterns below are
// the tokens each app adds to its webview's UA string.

const APPS = [
  ['instagram', /Instagram/i],
  ['threads', /Barcelona/],
  ['messenger', /MessengerForiOS|MessengerLite|Orca-Android|FB_IAB\/(MESSENGER|Orca)/i],
  ['facebook', /FBAN|FBAV|FB_IAB|FBIOS|FB4A/],
  ['tiktok', /musical_ly|BytedanceWebview|TikTok|trill_/i],
  ['snapchat', /Snapchat/i],
  ['pinterest', /Pinterest/i],
  ['linkedin', /LinkedInApp/i],
  ['twitter', /Twitter/i],
  ['line', /\bLine\//],
  ['wechat', /MicroMessenger/i],
];

// Display names for the "doesn't work inside …" note
const APP_NAMES = {
  instagram: 'Instagram',
  threads: 'Threads',
  messenger: 'Messenger',
  facebook: 'Facebook',
  tiktok: 'TikTok',
  snapchat: 'Snapchat',
  pinterest: 'Pinterest',
  linkedin: 'LinkedIn',
  twitter: 'X',
  line: 'LINE',
  wechat: 'WeChat',
};

const osOf = (ua, nav) => {
  if (/Android/i.test(ua)) return 'android';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  // iPadOS 13+ reports itself as a Mac; touch points give it away
  if (/Macintosh/i.test(ua) && (nav?.maxTouchPoints ?? 0) > 1) return 'ios';
  return 'other';
};

// { inApp, app, appName, os }
//   app     — a key from APPS, 'webview' for an unnamed embedded browser, or
//             null in a real browser
//   appName — "Instagram" etc., null when the host app is unknown
export const detectInAppBrowser = (
  ua = typeof navigator !== 'undefined' ? navigator.userAgent : '',
  nav = typeof navigator !== 'undefined' ? navigator : null
) => {
  const os = osOf(ua, nav);
  const named = APPS.find(([, re]) => re.test(ua));
  if (named) return { inApp: true, app: named[0], appName: APP_NAMES[named[0]], os };

  // Unnamed webviews. Android marks them with "; wv)". On iOS every real
  // browser (Safari, Chrome, Firefox, Edge) keeps "Safari/" in its UA and a
  // bare WKWebView does not — but neither does a home-screen web app, which
  // signs in fine, so that one is excluded.
  const androidWebview = os === 'android' && /; wv\)/.test(ua);
  const iosWebview =
    os === 'ios' && /AppleWebKit/i.test(ua) && !/Safari\//i.test(ua) && nav?.standalone !== true;
  if (androidWebview || iosWebview) return { inApp: true, app: 'webview', appName: null, os };

  return { inApp: false, app: null, appName: null, os };
};

// A URL that asks the OS to hand this page to the system browser, or null
// when the platform has no such hook (then the ⋯ menu hint and Copy link
// are what's left). Android: an intent the webview passes to the default
// browser. iOS 17+: Safari's x-safari- scheme; older iOS ignores the tap.
export const externalBrowserUrl = (href, os) => {
  let url;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (os === 'android') {
    return `intent://${url.host}${url.pathname}${url.search}#Intent;scheme=${url.protocol.replace(':', '')};action=android.intent.action.VIEW;end`;
  }
  if (os === 'ios') return `x-safari-${url.href}`;
  return null;
};
