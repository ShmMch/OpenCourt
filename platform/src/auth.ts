import { betterAuth } from 'better-auth';
import { APIError } from 'better-auth/api';
import type { AccountsEnv } from './env';

const times = { createdAt: 'created_at', updatedAt: 'updated_at' };

export function authOptions(env: AccountsEnv, origin: string) {
  return {
    database: env.DB,
    baseURL: origin,
    basePath: '/api/auth',
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [origin],
    telemetry: { enabled: false },
    rateLimit: { enabled: false }, // done by the Cloudflare binding in src/index.ts, without database writes
    advanced: { ipAddress: { disableIpTracking: true }, useSecureCookies: origin.startsWith('https://') },
    onAPIError: { errorURL: `${origin}/account` },
    socialProviders: {
      google: {
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
        prompt: 'select_account' as const,
        includeGrantedScopes: false,
        mapProfileToUser: () => ({ image: undefined }) // the photo is not needed
      }
    },
    user: { modelName: 'users', fields: { emailVerified: 'email_verified', ...times } },
    session: {
      modelName: 'sessions',
      fields: { userId: 'user_id', expiresAt: 'expires_at', ipAddress: 'ip_address', userAgent: 'user_agent', ...times },
      expiresIn: 30 * 86400,
      updateAge: 86400,
      cookieCache: { enabled: false } // a suspended member must lose access at once
    },
    account: {
      modelName: 'accounts',
      fields: {
        userId: 'user_id', accountId: 'account_id', providerId: 'provider_id', accessToken: 'access_token',
        refreshToken: 'refresh_token', idToken: 'id_token', accessTokenExpiresAt: 'access_token_expires_at',
        refreshTokenExpiresAt: 'refresh_token_expires_at', ...times
      },
      updateAccountOnSignIn: false,
      accountLinking: { enabled: false }
    },
    verification: { modelName: 'verifications', fields: { expiresAt: 'expires_at', ...times } },
    databaseHooks: {
      account: {
        create: {
          // We only need to know who she is. Google's tokens are dropped.
          before: async (a: Record<string, unknown>) => ({
            data: { ...a, accessToken: null, refreshToken: null, idToken: null, accessTokenExpiresAt: null, refreshTokenExpiresAt: null }
          })
        }
      },
      session: {
        create: {
          before: async (s: Record<string, unknown>) => {
            const u = await env.DB.prepare('SELECT status FROM users WHERE id = ?').bind(s.userId).first<{ status: string }>();
            if (u?.status === 'suspended') throw new APIError('FORBIDDEN', { message: 'account_suspended', code: 'account_suspended' });
            return { data: { ...s, ipAddress: null, userAgent: null } };
          }
        }
      }
    }
  };
}

const make = (env: AccountsEnv, origin: string) => betterAuth(authOptions(env, origin) as Parameters<typeof betterAuth>[0]);
let cached: { db: D1Database; origin: string; auth: ReturnType<typeof make> } | null = null;

/** One instance per isolate: building it on every request would waste CPU time. */
export function getAuth(env: AccountsEnv, origin: string) {
  if (cached?.db !== env.DB || cached.origin !== origin) cached = { db: env.DB, origin, auth: make(env, origin) };
  return cached.auth;
}
