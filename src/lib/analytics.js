import { supabase } from './supabase';

// Lightweight usage analytics: events queue up locally and flush to the
// usage_events table in batches, so tracking never blocks the UI and a
// flaky connection just means a slightly late batch. Screen time is
// measured as "segments" — one per (path, category, mode) — closed when
// any of those change, the tab hides, or the page unloads.

const FLUSH_INTERVAL_MS = 10_000;
// Ignore sub-second segments (redirects, mode-switch churn) …
const MIN_SEGMENT_MS = 1_000;
// … and cap a single segment so a tablet left face-up on a lesson all
// afternoon doesn't count as hours of learning
const MAX_SEGMENT_MS = 30 * 60 * 1000;

const sessionId = crypto.randomUUID();

let auth = null; // { userId, email, token }
// Active child profile, set by ChildProfileContext so events are per-kid
let activeChildId = null;
// The family the device's login belongs to (FamilyContext) — what the
// parents' progress panel reads events by; user_id stays the actual login
let familyId = null;
let queue = [];
let flushTimer = null;
let segment = null; // { path, category, mode, startedAt }
let context = { category: null, mode: null };
// Segment paused because the tab went hidden; restored on return
let pendingResume = null;

supabase.auth.onAuthStateChange((_event, session) => {
  if (session?.user) {
    auth = {
      userId: session.user.id,
      email: session.user.email ?? null,
      token: session.access_token,
    };
    drainAuthFunnel(session.user);
  } else {
    auth = null;
    queue = [];
    segment = null;
    pendingResume = null;
  }
});

export const setAnalyticsChild = (childId) => {
  activeChildId = childId ?? null;
};

export const setAnalyticsFamily = (id) => {
  familyId = id ?? null;
};

const row = (event, fields = {}) => ({
  user_id: auth.userId,
  email: auth.email,
  family_id: familyId ?? auth.userId,
  child_id: activeChildId,
  session_id: sessionId,
  event,
  path: fields.path ?? null,
  category: fields.category ?? null,
  mode: fields.mode ?? null,
  item: fields.item ?? null,
  duration_ms: fields.durationMs ?? null,
  meta: fields.meta ?? {},
  occurred_at: new Date().toISOString(),
});

// keepalive lets the final batch survive page unload (sendBeacon can't set
// the auth headers Supabase needs, plain fetch can)
const flush = () => {
  if (!auth || queue.length === 0) return;
  const batch = queue;
  queue = [];
  fetch(`${import.meta.env.VITE_SUPABASE_URL}/rest/v1/usage_events`, {
    method: 'POST',
    keepalive: true,
    headers: {
      'Content-Type': 'application/json',
      apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
      Authorization: `Bearer ${auth.token}`,
      Prefer: 'return=minimal',
    },
    body: JSON.stringify(batch),
  }).catch(() => {
    // Network hiccup: put the batch back and let the next flush retry
    queue = batch.concat(queue);
  });
};

export const track = (event, fields = {}) => {
  if (!auth) return;
  queue.push(row(event, fields));
  if (!flushTimer) {
    flushTimer = setInterval(flush, FLUSH_INTERVAL_MS);
  }
};

// ---- Sign-in funnel ------------------------------------------------------
// usage_events only accepts rows from a signed-in user, but the sign-in
// funnel happens before there is one. So those events wait in localStorage
// (which survives the Google redirect and a closed tab) and are written,
// with their original times, the moment a sign-in on this device succeeds.
// The blind spot: someone who never gets in from this browser leaves no
// rows — counting those needs an anonymous route (AD_LAUNCH_PLAN item 7).
//
//   auth_in_app_browser   meta { app, os }           once per page session
//   auth_method_chosen    meta { method }            google | apple | email
//   auth_code_requested   meta { resend }
//   auth_code_verified
//   auth_failed           meta { method, stage, reason }
//   auth_completed        meta { method, new_account }   written on drain
//
// Every row also carries meta.in_app (the host app, or false).

const LS_AUTH_FUNNEL = 'authFunnel-v1';
const AUTH_FUNNEL_MAX = 40;
const AUTH_FUNNEL_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const NEW_ACCOUNT_WINDOW_MS = 10 * 60 * 1000;

const readAuthFunnel = () => {
  try {
    const rows = JSON.parse(localStorage.getItem(LS_AUTH_FUNNEL));
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
};

const writeAuthFunnel = (rows) => {
  try {
    if (rows.length) localStorage.setItem(LS_AUTH_FUNNEL, JSON.stringify(rows));
    else localStorage.removeItem(LS_AUTH_FUNNEL);
  } catch {
    /* private mode: the funnel is simply not recorded */
  }
};

export const trackAuth = (event, meta = {}) => {
  if (auth) {
    track(event, { path: window.location.pathname, meta });
    return;
  }
  const rows = readAuthFunnel();
  rows.push({
    event,
    meta,
    path: window.location.pathname,
    session_id: sessionId,
    occurred_at: new Date().toISOString(),
  });
  writeAuthFunnel(rows.slice(-AUTH_FUNNEL_MAX));
};

function drainAuthFunnel(user) {
  const pending = readAuthFunnel();
  if (pending.length === 0) return;
  writeAuthFunnel([]);
  const fresh = pending.filter(
    (p) => Date.now() - new Date(p.occurred_at).getTime() < AUTH_FUNNEL_TTL_MS
  );
  if (fresh.length === 0) return;
  for (const p of fresh) {
    queue.push({
      ...row(p.event, { path: p.path, meta: { ...p.meta, pre_auth: true } }),
      session_id: p.session_id,
      occurred_at: p.occurred_at,
    });
  }
  // The funnel's last step: which method this sign-in finished with
  const chosen = [...fresh].reverse().find((p) => p.event === 'auth_method_chosen');
  if (chosen) {
    const createdAt = new Date(user.created_at ?? 0).getTime();
    queue.push(
      row('auth_completed', {
        path: window.location.pathname,
        meta: {
          method: chosen.meta?.method ?? null,
          in_app: chosen.meta?.in_app ?? false,
          new_account: Date.now() - createdAt < NEW_ACCOUNT_WINDOW_MS,
        },
      })
    );
  }
  if (!flushTimer) {
    flushTimer = setInterval(flush, FLUSH_INTERVAL_MS);
  }
}

const endSegment = () => {
  if (!segment) return;
  const { path, category, mode, startedAt } = segment;
  segment = null;
  const durationMs = Math.min(Date.now() - startedAt, MAX_SEGMENT_MS);
  if (durationMs < MIN_SEGMENT_MS) return;
  track('page_view', { path, category, mode, durationMs });
};

// Both the route watcher (path + category) and screen components (mode)
// call this with partial patches; whichever runs first, the segment
// converges on the right (path, category, mode) and the sub-second
// intermediate segments are dropped by MIN_SEGMENT_MS.
export const setScreenContext = (patch) => {
  if (!auth) return;
  const path = window.location.pathname;
  context = { ...context, ...patch };
  if (
    segment &&
    segment.path === path &&
    segment.category === context.category &&
    segment.mode === context.mode
  ) {
    return;
  }
  endSegment();
  segment = {
    path,
    category: context.category,
    mode: context.mode,
    startedAt: Date.now(),
  };
};

// A hidden tab stops the clock: close out the running segment (a killed
// mobile tab never fires pagehide) and restart it if the child comes back
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    pendingResume = segment
      ? { path: segment.path, category: segment.category, mode: segment.mode }
      : null;
    endSegment();
    flush();
  } else if (pendingResume) {
    segment = { ...pendingResume, startedAt: Date.now() };
    pendingResume = null;
  }
});

window.addEventListener('pagehide', () => {
  endSegment();
  flush();
});
