import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import express, { type NextFunction, type Request, type Response } from 'express';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import * as z from 'zod';
import { openDb } from './db.ts';
import { HttpError, Service, type ExportData } from './service.ts';
import { createAuth } from './auth.ts';
import { handleMcp } from './mcp.ts';
import { CalTrack, NotConnectedError } from './caltrack.ts';
import { onChange } from './events.ts';
import { dateStr, focusCreate, habitCreate, habitUpdate, pageCreate, pageUpdate, settingsUpdate } from './schemas.ts';
import { isDateString } from '../shared/dates.ts';

try {
  process.loadEnvFile('.env');
} catch {
  /* no .env file */
}

const dev = process.argv.includes('--dev');
const port = Number(process.env.PORT) || 8787;

const db = await openDb();
const svc = new Service(db);
const caltrack = new CalTrack(db);
// On Render (or any production host) the app is public, so a password is mandatory there.
const auth = await createAuth(svc, { requirePassword: Boolean(process.env.RENDER) || process.env.NODE_ENV === 'production' });

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(
  compression({
    filter: (req, res) => !req.path.startsWith('/mcp') && req.path !== '/api/events' && compression.filter(req, res),
  }),
);
app.use(cookieParser());
app.use(express.json({ limit: '10mb' }));
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  next();
});

const parse = <T>(schema: z.ZodType<T>, value: unknown): T => {
  const r = schema.safeParse(value);
  if (!r.success) throw new HttpError(400, r.error.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; '));
  return r.data;
};
const param = (req: Request, name: string) => String(req.params[name]);

// ---------- public ----------

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, db: db.kind });
});

app.get('/api/session', (req, res) => {
  res.json({ signedIn: auth.isUser(req), passwordRequired: auth.passwordRequired });
});

app.post('/api/login', (req, res) => auth.login(req, res));
app.post('/api/logout', (_req, res) => {
  auth.logout(res);
  res.json({ ok: true });
});

// CalTrack sends the browser back here after sign-in. Public on purpose: the one-time state, stored when a
// signed-in user started the link, is what ties this request to them.
app.get('/api/caltrack/callback', async (req, res) => {
  const { code, state, error } = req.query;
  if (typeof error === 'string' || typeof code !== 'string' || typeof state !== 'string') {
    res.redirect(303, `/?caltrack=${error === 'access_denied' ? 'denied' : 'error'}#/settings`);
    return;
  }
  try {
    await caltrack.finishConnect(code, state);
    res.redirect(303, '/?caltrack=connected');
  } catch (err) {
    console.warn('[caltrack] sign-in failed:', err instanceof Error ? err.message : err);
    res.redirect(303, '/?caltrack=error#/settings');
  }
});

// ---------- MCP (agents) ----------

const mcpRoute = async (req: Request, res: Response) => {
  if (!(await auth.isAgent(req, req.params.token as string | undefined))) {
    res.status(401).json({ jsonrpc: '2.0', error: { code: -32001, message: 'Missing or wrong agent token' }, id: null });
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).set('Allow', 'POST').json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed' }, id: null });
    return;
  }
  await handleMcp(svc, req, res);
};
app.all('/mcp', mcpRoute);
app.all('/mcp/:token', mcpRoute);

// ---------- REST API (browser session or agent token) ----------

const api = express.Router();
api.use(auth.requireAny);

api.get('/snapshot', async (_req, res) => {
  res.json(await svc.snapshot());
});

api.get('/events', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(': connected\n\n');
  const off = onChange((e) => res.write(`data: ${JSON.stringify(e)}\n\n`));
  const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
  req.on('close', () => {
    off();
    clearInterval(ping);
  });
});

api.put('/settings', async (req, res) => {
  res.json(await svc.updateSettings(parse(settingsUpdate, req.body), req.actor!));
});

api.get('/agent', async (req, res) => {
  if (req.actor?.source !== 'user') throw new HttpError(403, 'Only the signed-in user can see the agent token');
  res.json({ token: await auth.agentToken(), fromEnv: Boolean(process.env.AGENT_TOKEN?.trim()) });
});

api.post('/agent/rotate', async (req, res) => {
  if (req.actor?.source !== 'user') throw new HttpError(403, 'Only the signed-in user can rotate the agent token');
  res.json({ token: await auth.rotateAgentToken() });
});

// habits
api.get('/habits', async (_req, res) => {
  res.json(await svc.listHabits(true));
});
api.post('/habits', async (req, res) => {
  res.status(201).json(await svc.createHabit(parse(habitCreate, req.body), req.actor!));
});
api.patch('/habits/:id', async (req, res) => {
  res.json(await svc.updateHabit(param(req, 'id'), parse(habitUpdate, req.body), req.actor!));
});
api.post('/habits/:id/archive', async (req, res) => {
  res.json(await svc.archiveHabit(param(req, 'id'), req.body?.archived !== false, req.actor!));
});
api.delete('/habits/:id', async (req, res) => {
  await svc.deleteHabit(param(req, 'id'), req.actor!);
  res.status(204).end();
});
api.post('/habits/reorder', async (req, res) => {
  res.json(await svc.reorderHabits(parse(z.object({ ids: z.array(z.string()) }), req.body).ids, req.actor!));
});

// entries & days
api.put('/entries', async (req, res) => {
  const b = parse(z.object({ habitId: z.string(), date: dateStr, value: z.number().min(0) }), req.body);
  const r = await svc.setEntry(b.habitId, b.date, b.value, req.actor!);
  res.json({ habitId: b.habitId, date: r.date, value: r.value, done: r.done });
});
api.put('/days/:date', async (req, res) => {
  const b = parse(z.object({ sleepHours: z.number().min(0).max(24).nullable() }), req.body);
  res.json(await svc.setSleep(await svc.resolveDate(param(req, 'date')), b.sleepHours, req.actor!));
});
api.get('/day/:date', async (req, res) => {
  res.json(await svc.describeDay(await svc.resolveDate(param(req, 'date'))));
});
api.get('/stats', async (req, res) => {
  const from = String(req.query.from ?? '');
  const to = String(req.query.to ?? (await svc.today()));
  if (!isDateString(from) || !isDateString(to)) throw new HttpError(400, 'Pass from and to as YYYY-MM-DD');
  const ids = typeof req.query.habits === 'string' && req.query.habits ? req.query.habits.split(',') : undefined;
  res.json(await svc.stats(from, to, ids));
});

// focus sessions (Zen)
api.get('/focus', async (req, res) => {
  const from = typeof req.query.from === 'string' && isDateString(req.query.from) ? req.query.from : undefined;
  const to = typeof req.query.to === 'string' && isDateString(req.query.to) ? req.query.to : undefined;
  res.json(await svc.listFocus(from, to));
});
api.post('/focus', async (req, res) => {
  res.status(201).json(await svc.logFocus(parse(focusCreate, req.body), req.actor!));
});
api.delete('/focus/:id', async (req, res) => {
  await svc.deleteFocus(param(req, 'id'), req.actor!);
  res.status(204).end();
});

// journal & pages
api.get('/journal/:date', async (req, res) => {
  const p = await svc.getDailyPage(await svc.resolveDate(param(req, 'date')));
  res.json(p);
});
api.put('/journal/:date', async (req, res) => {
  const b = parse(z.object({ content: z.string().max(500_000).optional(), append: z.string().max(500_000).optional() }), req.body);
  res.json(await svc.writeDailyPage(await svc.resolveDate(param(req, 'date')), b, req.actor!));
});
api.get('/pages', async (req, res) => {
  const kind = req.query.kind === 'daily' || req.query.kind === 'page' ? req.query.kind : undefined;
  res.json(await svc.listPages({ kind }));
});
api.get('/pages/:id', async (req, res) => {
  res.json(await svc.getPage(param(req, 'id')));
});
api.post('/pages', async (req, res) => {
  res.status(201).json(await svc.createPage(parse(pageCreate, req.body), req.actor!));
});
api.patch('/pages/:id', async (req, res) => {
  res.json(await svc.updatePage(param(req, 'id'), parse(pageUpdate, req.body), req.actor!));
});
api.delete('/pages/:id', async (req, res) => {
  await svc.deletePage(param(req, 'id'), req.actor!);
  res.status(204).end();
});
api.get('/search', async (req, res) => {
  res.json(await svc.searchPages(String(req.query.q ?? ''), 30));
});

// backup
api.get('/export', async (_req, res) => {
  res.setHeader('Content-Disposition', `attachment; filename="habits-${new Date().toISOString().slice(0, 10)}.json"`);
  res.json(await svc.exportAll());
});
api.post('/import', async (req, res) => {
  await svc.importAll(req.body as ExportData, req.actor!);
  res.json({ ok: true });
});

// CalTrack link
api.get('/caltrack', async (_req, res) => {
  res.json(await caltrack.status());
});
api.get('/caltrack/connect', async (req, res) => {
  try {
    res.redirect(303, (await caltrack.beginConnect(`${req.protocol}://${req.get('host')}`)).toString());
  } catch (err) {
    console.warn('[caltrack] could not start sign-in:', err instanceof Error ? err.message : err);
    res.redirect(303, '/?caltrack=unreachable#/settings');
  }
});
api.delete('/caltrack', async (_req, res) => {
  await caltrack.disconnect();
  res.status(204).end();
});
api.get('/caltrack/calories', async (req, res) => {
  const today = await svc.today();
  const date = typeof req.query.date === 'string' && isDateString(req.query.date) ? req.query.date : today;
  try {
    res.json({ connected: true, ...(await caltrack.calories(date, today)) });
  } catch (err) {
    if (err instanceof NotConnectedError) {
      res.json({ connected: false });
      return;
    }
    console.warn('[caltrack] calories failed:', err instanceof Error ? err.message : err);
    res.status(502).json({ error: "CalTrack didn't respond" });
  }
});

api.use((_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

app.use('/api', api);

// ---------- web app ----------

const server = http.createServer(app);

if (dev) {
  const { createServer } = await import('vite');
  const vite = await createServer({ server: { middlewareMode: true, hmr: { server } }, appType: 'spa' });
  app.use(vite.middlewares);
} else {
  const dist = path.resolve('dist');
  if (!fs.existsSync(path.join(dist, 'index.html'))) throw new Error('Run `npm run build` first (dist/index.html is missing).');
  app.use('/assets', express.static(path.join(dist, 'assets'), { immutable: true, maxAge: '1y' }));
  app.use(express.static(dist, { index: false, maxAge: '1h' }));
  app.get('/{*splat}', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(dist, 'index.html'));
  });
}

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const status = err instanceof HttpError ? err.status : 500;
  if (status === 500) console.error(err);
  const message = err instanceof Error ? err.message : 'Something went wrong';
  if (!res.headersSent) res.status(status).json({ error: status === 500 && !dev ? 'Something went wrong' : message });
});

server.listen(port, () => {
  console.log(`\n  Habit tracker running at http://localhost:${port}  (${dev ? 'dev' : 'production'}, database: ${db.kind})`);
  console.log(`  MCP endpoint: http://localhost:${port}/mcp\n`);
  if (process.env.RENDER && db.kind !== 'postgres') {
    console.warn('  WARNING: DATABASE_URL is not set. Render wipes the disk on every deploy and restart,');
    console.warn('  so habits and journal entries saved here will be lost. Add a Neon connection string.\n');
  }
});

const shutdown = async () => {
  server.close();
  await db.close().catch(() => {});
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
