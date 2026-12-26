export type Env = {
  ASSETS: Fetcher;
  APP_ENV: 'development' | 'preview' | 'staging' | 'production';
  // Accounts need all of these. Until they are configured the site works without accounts.
  DB?: D1Database;
  BETTER_AUTH_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** Google address that becomes the first super administrator. Ignored once one exists. */
  BOOTSTRAP_ADMIN_EMAIL?: string;
  /** Robot check. Both are needed. */
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET?: string;
  AUTH_LIMITER?: RateLimit;
  API_LIMITER?: RateLimit;
};
export type AccountsEnv = Env & Required<Pick<Env, 'DB' | 'BETTER_AUTH_SECRET' | 'GOOGLE_CLIENT_ID' | 'GOOGLE_CLIENT_SECRET'>>;

export const accountsReady = (e: Env): e is AccountsEnv =>
  !!(e.DB && e.BETTER_AUTH_SECRET && e.BETTER_AUTH_SECRET.length >= 32 && e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET);
