import fs from 'node:fs';
import path from 'node:path';

export type QueryFn = <T = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<T[]>;

export interface Db {
  kind: 'postgres' | 'pglite';
  query: QueryFn;
  /** Run several statements atomically. */
  tx<T>(fn: (q: QueryFn) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const SCHEMA = `
create table if not exists habits (
  id text primary key,
  name text not null,
  icon text not null default 'circle',
  color text not null default 'blue',
  kind text not null default 'check',
  target double precision not null default 1,
  unit text,
  schedule text not null default 'daily',
  weekdays_mask integer not null default 127,
  weekly_target integer not null default 3,
  description text not null default '',
  sort_order integer not null default 0,
  start_date text not null,
  end_date text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists entries (
  habit_id text not null references habits(id) on delete cascade,
  date text not null,
  value double precision not null,
  updated_at timestamptz not null default now(),
  primary key (habit_id, date)
);
create index if not exists entries_date_idx on entries(date);

create table if not exists days (
  date text primary key,
  sleep_hours double precision,
  updated_at timestamptz not null default now()
);

create table if not exists pages (
  id text primary key,
  kind text not null default 'page',
  date text unique,
  title text not null default '',
  icon text,
  content text not null default '',
  parent_id text references pages(id) on delete set null,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists pages_kind_idx on pages(kind, updated_at desc);

create table if not exists focus_sessions (
  id text primary key,
  date text not null,
  started_at timestamptz not null,
  minutes double precision not null,
  planned double precision not null,
  completed boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists focus_sessions_date_idx on focus_sessions(date);

create table if not exists settings (
  key text primary key,
  value text not null
);

-- Supabase serves the public schema over its Data API to anyone with the project's public key. Row-level
-- security with no policies shuts that door; Dew connects as the tables' owner, which RLS doesn't restrict.
alter table habits enable row level security;
alter table entries enable row level security;
alter table days enable row level security;
alter table pages enable row level security;
alter table focus_sessions enable row level security;
alter table settings enable row level security;
`;

export async function openDb(): Promise<Db> {
  const url = process.env.DATABASE_URL?.trim();
  let db: Db;
  if (url) {
    const { default: pg } = await import('pg');
    const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
    const pool = new pg.Pool({
      connectionString: url,
      ssl: local ? undefined : { rejectUnauthorized: false },
      max: 5,
      idleTimeoutMillis: 30_000,
    });
    pool.on('error', (err) => console.error('[db] idle client error', err.message));
    db = {
      kind: 'postgres',
      async query<T>(sql: string, params?: unknown[]) {
        const r = await pool.query(sql, params as unknown[]);
        return r.rows as T[];
      },
      async tx(fn) {
        const client = await pool.connect();
        try {
          await client.query('begin');
          const out = await fn(async <T>(sql: string, params?: unknown[]) => (await client.query(sql, params as unknown[])).rows as T[]);
          await client.query('commit');
          return out;
        } catch (err) {
          await client.query('rollback').catch(() => {});
          throw err;
        } finally {
          client.release();
        }
      },
      close: () => pool.end(),
    };
    await pool.query(SCHEMA);
  } else {
    const { PGlite } = await import('@electric-sql/pglite');
    const dir = path.resolve(process.env.PGLITE_DIR ?? 'data/pglite');
    fs.mkdirSync(dir, { recursive: true });
    const lite = await PGlite.create(dir);
    db = {
      kind: 'pglite',
      async query<T>(sql: string, params?: unknown[]) {
        const r = await lite.query<T>(sql, params as unknown[]);
        return r.rows;
      },
      tx: (fn) => lite.transaction((t) => fn(async <T>(sql: string, params?: unknown[]) => (await t.query<T>(sql, params as unknown[])).rows)),
      close: () => lite.close(),
    };
    await lite.exec(SCHEMA);
  }
  return db;
}
