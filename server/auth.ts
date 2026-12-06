import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { Actor, Service } from './service.ts';

const COOKIE = 'ht_session';
const SESSION_DAYS = 180;

function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

export interface Auth {
  passwordRequired: boolean;
  isUser(req: Request): boolean;
  agentToken(): Promise<string>;
  rotateAgentToken(): Promise<string>;
  isAgent(req: Request, pathToken?: string): Promise<boolean>;
  login(req: Request, res: Response): Promise<void>;
  logout(res: Response): void;
  /** Allows a signed-in browser or an agent token. Sets req.actor. */
  requireAny: (req: Request, res: Response, next: NextFunction) => Promise<void>;
}

declare module 'express-serve-static-core' {
  interface Request {
    actor?: Actor;
  }
}

export async function createAuth(svc: Service, opts: { requirePassword: boolean }): Promise<Auth> {
  const password = process.env.APP_PASSWORD?.trim() || '';
  if (opts.requirePassword && !password) {
    throw new Error('APP_PASSWORD must be set when the app runs in production (it is reachable from the internet).');
  }
  if (!password) console.warn('[auth] APP_PASSWORD is not set: the web app is open to anyone who can reach this port.');

  const secret = process.env.SESSION_SECRET?.trim() || (await svc.getSecret('session_secret'));
  // Changing the password signs every browser out.
  const pwTag = crypto.createHash('sha256').update(password).digest('base64url').slice(0, 12);
  const envToken = process.env.AGENT_TOKEN?.trim() || null;

  const sign = (payload: string) => crypto.createHmac('sha256', secret).update(payload).digest('base64url');

  function isUser(req: Request): boolean {
    if (!password) return true;
    const raw: string | undefined = req.cookies?.[COOKIE];
    if (!raw) return false;
    const [exp, tag, mac] = raw.split('.');
    if (!exp || !mac || tag !== pwTag) return false;
    if (!safeEqual(mac, sign(`${exp}.${tag}`))) return false;
    return Number(exp) > Date.now();
  }

  // Read from the database each time so a token rotated on another server (laptop vs. Render) applies everywhere.
  async function agentToken() {
    return envToken ?? (await svc.getSecret('agent_token'));
  }

  async function isAgent(req: Request, pathToken?: string) {
    const header = req.headers.authorization ?? '';
    const bearer = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
    const given = bearer || pathToken || '';
    if (!given) return false;
    return safeEqual(given, await agentToken());
  }

  // Slow down password guessing: 8 misses per address per 15 minutes.
  const misses = new Map<string, { n: number; until: number }>();

  async function login(req: Request, res: Response) {
    const ip = req.ip ?? 'unknown';
    const m = misses.get(ip);
    if (m && m.n >= 8 && m.until > Date.now()) {
      res.status(429).json({ error: 'Too many attempts. Try again in a few minutes.' });
      return;
    }
    const given = typeof req.body?.password === 'string' ? req.body.password : '';
    if (password && !safeEqual(given, password)) {
      const next = m && m.until > Date.now() ? { n: m.n + 1, until: m.until } : { n: 1, until: Date.now() + 15 * 60_000 };
      misses.set(ip, next);
      await new Promise((r) => setTimeout(r, 400));
      res.status(401).json({ error: 'Wrong password' });
      return;
    }
    misses.delete(ip);
    const exp = String(Date.now() + SESSION_DAYS * 86_400_000);
    res.cookie(COOKIE, `${exp}.${pwTag}.${sign(`${exp}.${pwTag}`)}`, {
      httpOnly: true,
      sameSite: 'lax',
      secure: req.secure,
      maxAge: SESSION_DAYS * 86_400_000,
      path: '/',
    });
    res.json({ ok: true });
  }

  return {
    passwordRequired: Boolean(password),
    isUser,
    agentToken,
    async rotateAgentToken() {
      if (envToken) throw new Error('The agent token is set by the AGENT_TOKEN environment variable; change it there.');
      return svc.getSecret('agent_token', true);
    },
    isAgent,
    login,
    logout(res) {
      res.clearCookie(COOKIE, { path: '/' });
    },
    async requireAny(req, res, next) {
      if (await isAgent(req)) {
        req.actor = { source: 'agent' };
        return next();
      }
      if (isUser(req)) {
        const cid = req.headers['x-client-id'];
        req.actor = { source: 'user', clientId: typeof cid === 'string' ? cid.slice(0, 64) : undefined };
        return next();
      }
      res.status(401).json({ error: 'Sign in first' });
    },
  };
}
