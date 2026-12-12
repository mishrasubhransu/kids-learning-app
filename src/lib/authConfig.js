// Sign-in knobs in one place. The values marked "must match Supabase" mirror
// settings in the Supabase dashboard (Authentication → Sign In / Providers →
// Email): if one changes there, change it here too.

// Sign in with Apple is built but dark: it needs the Apple provider enabled
// in Supabase (Services ID + key from the Apple Developer account) first.
// Flip this once that is done.
export const APPLE_SIGN_IN_ENABLED = false;

// Digits in the emailed code — must match Supabase "Email OTP Length"
export const EMAIL_OTP_LENGTH = 6;

// How long an emailed code stays valid — must match Supabase "Email OTP
// Expiration" (seconds). Only used to tell "expired" apart from "mistyped";
// the server decides either way.
export const EMAIL_OTP_EXPIRY_S = 3600;

// Supabase refuses a second email to the same address inside this window
// ("Minimum interval per user"), so the Resend button counts it down
export const RESEND_COOLDOWN_S = 60;

// "I'm a parent or guardian, 18 or older" is asked once per account at
// sign-up. Accounts created before this instant predate the question and
// are never interrupted with it (set to null to ask every account once).
export const GUARDIAN_REQUIRED_FROM = '2026-12-11T00:00:00Z';

// Stored with each confirmation so a later rewording can be told apart
export const GUARDIAN_WORDING_VERSION = '2026-12-11';
