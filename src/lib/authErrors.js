// Turns a Supabase auth error into a short reason key. The key picks the
// parent-facing message ('login.err.<reason>' in the strings tables) and is
// what the auth_failed analytics event records — raw Supabase wording
// ("Token has expired or is invalid") never reaches the screen.
//
// Returns { reason, seconds? } — seconds only for 'email_cooldown'.

export const classifyAuthError = (error) => {
  const code = error?.code ?? '';
  const status = error?.status ?? null;
  const message = String(error?.message ?? '');

  // "For security purposes, you can only request this after 37 seconds."
  const wait = message.match(/after (\d+) seconds?/i);
  if (wait) return { reason: 'email_cooldown', seconds: Number(wait[1]) };

  // The project's emails-per-hour cap (tiny on Supabase's built-in sender)
  if (code === 'over_email_send_rate_limit' || /email rate limit/i.test(message)) {
    return { reason: 'email_rate_limit' };
  }
  if (code === 'over_request_rate_limit' || status === 429) return { reason: 'rate_limit' };

  // Supabase answers a mistyped code and an expired one identically
  if (code === 'otp_expired' || /expired or is invalid/i.test(message)) {
    return { reason: 'code_invalid' };
  }

  if (
    code === 'email_provider_disabled' ||
    code === 'otp_disabled' ||
    /logins are disabled|not allowed for otp/i.test(message)
  ) {
    return { reason: 'email_unavailable' };
  }
  if (code === 'signup_disabled') return { reason: 'signup_closed' };
  if (code === 'provider_disabled' || /provider is not enabled/i.test(message)) {
    return { reason: 'provider_unavailable' };
  }

  if (
    code === 'validation_failed' ||
    code === 'email_address_invalid' ||
    /validate email|invalid.*email|email.*invalid/i.test(message)
  ) {
    return { reason: 'email_invalid' };
  }

  if (
    error?.name === 'AuthRetryableFetchError' ||
    status === 0 ||
    /failed to fetch|network|load failed/i.test(message)
  ) {
    return { reason: 'network' };
  }

  return { reason: 'unknown' };
};
