/**
 * CalTrack link: Dew signs in to the user's CalTrack MCP server the same way Claude does (OAuth with dynamic
 * client registration and PKCE), keeps the tokens in the settings table, and reads the day's calories by
 * calling CalTrack's tools.
 */
import crypto from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport, StreamableHTTPError } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import {
  discoverAuthorizationServerMetadata,
  exchangeAuthorization,
  refreshAuthorization,
  registerClient,
  startAuthorization,
} from '@modelcontextprotocol/sdk/client/auth.js';
import { OAuthError } from '@modelcontextprotocol/sdk/server/auth/errors.js';
import type { AuthorizationServerMetadata, OAuthClientInformationFull } from '@modelcontextprotocol/sdk/shared/auth.js';
import type { Db } from './db.ts';

export const CALTRACK_URL = (process.env.CALTRACK_URL?.trim() || 'https://caltrack-mcp.onrender.com').replace(/\/+$/, '');
export const CALTRACK_APP_URL = `${CALTRACK_URL}/app`;
const MCP_URL = new URL(`${CALTRACK_URL}/mcp`);
const SCOPE = 'caltrack';
const CALLBACK_PATH = '/api/caltrack/callback';
// CalTrack sleeps on Render's free plan and can take most of a minute to wake.
const TIMEOUT_MS = 75_000;

const KEY_AUTH = 'caltrack:auth';
const KEY_PENDING = 'caltrack:pending';
const keyClient = (origin: string) => `caltrack:client:${origin}`;

interface StoredAuth {
  client: OAuthClientInformationFull;
  accessToken: string;
  refreshToken: string | null;
  /** ms since epoch */
  expiresAt: number;
  connectedAt: string;
}

interface Pending {
  state: string;
  codeVerifier: string;
  origin: string;
  createdAt: number;
}

export interface Calories {
  date: string;
  eaten: number;
  /** Daily calorie goal, or null when no goals are set in CalTrack. */
  target: number | null;
}

export class NotConnectedError extends Error {
  constructor() {
    super('CalTrack is not connected');
  }
}

const withTimeout: typeof fetch = (input, init) => fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(TIMEOUT_MS) });

export class CalTrack {
  private metadata: AuthorizationServerMetadata | undefined;
  private refreshing: Promise<StoredAuth> | null = null;
  private cache = new Map<string, { at: number; value: Calories }>();
  private inflight = new Map<string, Promise<Calories>>();

  constructor(private db: Db) {}

  // ---------- storage ----------

  private async read<T>(key: string): Promise<T | null> {
    const rows = await this.db.query<{ value: string }>(`select value from settings where key = $1`, [key]);
    if (!rows[0]) return null;
    try {
      return JSON.parse(rows[0].value) as T;
    } catch {
      return null;
    }
  }

  private async write(key: string, value: unknown) {
    await this.db.query(`insert into settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value`, [
      key,
      JSON.stringify(value),
    ]);
  }

  private async remove(key: string) {
    await this.db.query(`delete from settings where key = $1`, [key]);
  }

  private async serverMetadata(): Promise<AuthorizationServerMetadata | undefined> {
    this.metadata ??= await discoverAuthorizationServerMetadata(CALTRACK_URL, { fetchFn: withTimeout });
    return this.metadata;
  }

  // ---------- connecting ----------

  async status(): Promise<{ connected: boolean; connectedAt: string | null; appUrl: string }> {
    const auth = await this.read<StoredAuth>(KEY_AUTH);
    return { connected: !!auth, connectedAt: auth?.connectedAt ?? null, appUrl: CALTRACK_APP_URL };
  }

  /** Where to send the browser to sign in to CalTrack. `origin` is the address Dew is being used at. */
  async beginConnect(origin: string): Promise<URL> {
    const metadata = await this.serverMetadata();
    const redirectUrl = origin + CALLBACK_PATH;
    let client = await this.read<OAuthClientInformationFull>(keyClient(origin));
    if (!client) {
      client = await registerClient(CALTRACK_URL, {
        metadata,
        fetchFn: withTimeout,
        clientMetadata: {
          client_name: 'Dew',
          redirect_uris: [redirectUrl],
          grant_types: ['authorization_code', 'refresh_token'],
          response_types: ['code'],
          token_endpoint_auth_method: 'client_secret_post',
          scope: SCOPE,
        },
      });
      await this.write(keyClient(origin), client);
    }
    const state = crypto.randomBytes(24).toString('base64url');
    const { authorizationUrl, codeVerifier } = await startAuthorization(CALTRACK_URL, {
      metadata,
      clientInformation: client,
      redirectUrl,
      scope: SCOPE,
      state,
      resource: MCP_URL,
    });
    await this.write(KEY_PENDING, { state, codeVerifier, origin, createdAt: Date.now() } satisfies Pending);
    return authorizationUrl;
  }

  /** Finishes the sign-in when CalTrack sends the browser back. */
  async finishConnect(code: string, state: string): Promise<void> {
    const pending = await this.read<Pending>(KEY_PENDING);
    const okState =
      !!pending && pending.state.length === state.length && crypto.timingSafeEqual(Buffer.from(pending.state), Buffer.from(state));
    if (!pending || !okState || Date.now() - pending.createdAt > 15 * 60_000) {
      throw new Error('This CalTrack sign-in has expired. Start again from Dew.');
    }
    await this.remove(KEY_PENDING);
    const client = await this.read<OAuthClientInformationFull>(keyClient(pending.origin));
    if (!client) throw new Error('CalTrack sign-in lost its client registration. Start again from Dew.');
    const tokens = await exchangeAuthorization(CALTRACK_URL, {
      metadata: await this.serverMetadata(),
      clientInformation: client,
      authorizationCode: code,
      codeVerifier: pending.codeVerifier,
      redirectUri: pending.origin + CALLBACK_PATH,
      resource: MCP_URL,
      fetchFn: withTimeout,
    });
    await this.write(KEY_AUTH, {
      client,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token ?? null,
      expiresAt: Date.now() + (tokens.expires_in ?? 3600) * 1000,
      connectedAt: new Date().toISOString(),
    } satisfies StoredAuth);
    this.cache.clear();
  }

  async disconnect(): Promise<void> {
    const auth = await this.read<StoredAuth>(KEY_AUTH);
    await this.remove(KEY_AUTH);
    this.cache.clear();
    // Tell CalTrack too, so the connection leaves its list of connected apps. Best effort.
    const metadata = (await this.serverMetadata().catch(() => undefined)) as { revocation_endpoint?: string } | undefined;
    const revoke = metadata?.revocation_endpoint;
    if (auth?.refreshToken && revoke) {
      const body = new URLSearchParams({ token: auth.refreshToken, client_id: auth.client.client_id });
      if (auth.client.client_secret) body.set('client_secret', auth.client.client_secret);
      await withTimeout(revoke, { method: 'POST', body }).catch(() => undefined);
    }
  }

  // ---------- tokens ----------

  private async freshAuth(force = false): Promise<StoredAuth> {
    const auth = await this.read<StoredAuth>(KEY_AUTH);
    if (!auth) throw new NotConnectedError();
    if (!force && auth.expiresAt - Date.now() > 60_000) return auth;
    this.refreshing ??= this.refresh(auth).finally(() => (this.refreshing = null));
    return this.refreshing;
  }

  private async refresh(auth: StoredAuth): Promise<StoredAuth> {
    if (!auth.refreshToken) {
      await this.remove(KEY_AUTH);
      throw new NotConnectedError();
    }
    try {
      const tokens = await refreshAuthorization(CALTRACK_URL, {
        metadata: await this.serverMetadata(),
        clientInformation: auth.client,
        refreshToken: auth.refreshToken,
        resource: MCP_URL,
        fetchFn: withTimeout,
      });
      const next: StoredAuth = {
        ...auth,
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token ?? auth.refreshToken,
        expiresAt: Date.now() + (tokens.expires_in ?? 3600) * 1000,
      };
      await this.write(KEY_AUTH, next);
      return next;
    } catch (err) {
      if (!(err instanceof OAuthError) || err.errorCode !== 'invalid_grant') throw err;
      // Another copy of Dew on the same database may have just rotated the token: use theirs if so.
      const now = await this.read<StoredAuth>(KEY_AUTH);
      if (now && now.refreshToken !== auth.refreshToken) return now;
      // Otherwise the connection was revoked or has lapsed.
      await this.remove(KEY_AUTH);
      throw new NotConnectedError();
    }
  }

  // ---------- reading ----------

  private async callTool(name: string, args: Record<string, unknown>): Promise<{ text: string; isError: boolean }> {
    const attempt = async (auth: StoredAuth) => {
      const client = new Client({ name: 'dew', version: '1.0.0' });
      const transport = new StreamableHTTPClientTransport(MCP_URL, {
        requestInit: { headers: { Authorization: `Bearer ${auth.accessToken}` } },
        fetch: withTimeout,
      });
      try {
        await client.connect(transport);
        const result = await client.callTool({ name, arguments: args }, undefined, { timeout: TIMEOUT_MS });
        const text = (result.content as { type: string; text?: string }[] | undefined)?.find((c) => c.type === 'text')?.text ?? '';
        return { text, isError: !!result.isError };
      } finally {
        await client.close().catch(() => undefined);
      }
    };
    try {
      return await attempt(await this.freshAuth());
    } catch (err) {
      if (!(err instanceof StreamableHTTPError && err.code === 401)) throw err;
      return attempt(await this.freshAuth(true));
    }
  }

  /** Calories eaten on `date` (in CalTrack's timezone) against the daily goal. Cached briefly. */
  async calories(date: string, today: string): Promise<Calories> {
    const hit = this.cache.get(date);
    const ttl = date >= today ? 60_000 : 10 * 60_000;
    if (hit && Date.now() - hit.at < ttl) return hit.value;
    let job = this.inflight.get(date);
    if (!job) {
      job = this.fetchCalories(date).finally(() => this.inflight.delete(date));
      this.inflight.set(date, job);
    }
    const value = await job;
    this.cache.set(date, { at: Date.now(), value });
    return value;
  }

  private async fetchCalories(date: string): Promise<Calories> {
    // "Calories: 1234.5 / 2200 kcal (965.5 remaining)"
    const progress = await this.callTool('get_goal_progress', { date });
    const m = /Calories:\s*(-?[\d.]+)\s*\/\s*(-?[\d.]+)\s*kcal/i.exec(progress.text);
    if (!progress.isError && m) return { date, eaten: Number(m[1]), target: Number(m[2]) };

    // No goals in CalTrack yet: the day's meals still give the total. "Totals on 2026-12-06 (Europe/London): 1234 kcal, ..."
    const meals = await this.callTool('get_meals_by_date', { date });
    if (meals.isError) throw new Error(meals.text || 'CalTrack could not read that day');
    if (/^No meals logged/i.test(meals.text)) return { date, eaten: 0, target: null };
    const t = /^Totals[^:]*:\s*(-?[\d.]+)\s*kcal/im.exec(meals.text);
    if (!t) throw new Error('Unexpected reply from CalTrack');
    return { date, eaten: Number(t[1]), target: null };
  }
}
