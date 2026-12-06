# Dew

A habit tracker with a journal, built to be shared with AI agents. You check off habits day by day, log sleep, work in focused Zen sessions, write in a daily journal and free pages, and see how it all trends over a week, month, quarter or year. Claude (or any agent that speaks MCP or HTTP) can read and change all of it, and the app updates live when it does.

- **Habits:** yes/no, amounts ("8 glasses", "30 min"), specific weekdays, or a number of times per week.
- **Days:** each day has its habits and a sleep log. A day where everything is done gets a celebration.
- **Journal:** its own section, apart from your habits: an entry for each day plus free pages you can nest, with `/` commands for headings, lists, to-dos, quotes and code. Stored as Markdown so agents can read and edit it.
- **Zen:** a deep work timer. Focus sessions (25 minutes by default) with a short break after each and a long one after every fourth. While you focus it can play Mishary Rashid Alafasy's recitation of Juz Tabarak (Al-Mulk to Al-Mursalat) and soft rain, which also falls across the wallpaper on every screen. A muted synth chord and ripple mark the start, a singing bowl the end. The countdown shows in the tab bar and the browser tab, keeps running as you move around the app or reload, and finished sessions count as deep work in Insights.
- **Insights:** completion trend, calendar, per-habit and per-weekday rates, sleep and how it relates to your habits. Each chart has a table view.
- **Look:** translucent glass panels over a soft wallpaper, with Apple-style check circles, rings and controls. In Chrome and Edge the glass also bends the light at its edges.
- **Themes:** Auto (the wallpaper and light or dark text follow the real sun where you are: sunrise, day, sunset, night), Light and Dark.
- **Sound:** synthesized water-drop and synth sounds, no audio files. Turn them off or down in Settings. They never play over the recitation.

The recitation streams from [QuranicAudio.com](https://quranicaudio.com), falling back to mp3quran.net, so it needs an internet connection. The rain is synthesized and works offline. Dew remembers where you were in the recitation, and on a phone it can be paused from the lock screen.

## Run it on your laptop

Needs Node 22.12 or newer.

```sh
npm install
npm run dev
```

Open http://localhost:8787. Nothing else is required: data lives in an embedded Postgres database in `data/pglite`. No password is asked for on your own machine.

To run the production build locally instead: `npm run build`, then `npm start`.

## Put it online for your phone (free)

The app runs on Render's free tier. Render's disk is wiped on every deploy and restart, so the data has to live in a hosted database: Supabase's free Postgres (Render's own free Postgres is deleted after 30 days). Any Postgres works; Neon does too.

1. **Database.** Create a project at [supabase.com](https://supabase.com) and save the database password it asks for. Then click **Connect** at the top of the project and copy the **Session pooler** string (not "Direct connection": that one is IPv6-only and Render can't reach it). It looks like `postgresql://postgres.abcdefgh:[YOUR-PASSWORD]@aws-0-eu-west-2.pooler.supabase.com:5432/postgres`. Put your password in place of `[YOUR-PASSWORD]`, without the brackets. If the password has characters like `@`, `#` or `/`, URL-encode them (or pick a letters-and-digits password). Dew creates its tables on first start and turns on row-level security, so Supabase's public Data API can't read them.
2. **Code.** Push this folder to a GitHub repository (private is fine). `.gitignore` already keeps out `node_modules`, `data`, `dist` and `.env`.
3. **Render.** At [render.com](https://render.com), choose **New → Blueprint**, pick the repository, and Render reads `render.yaml`. When it asks for values, set:
   - `DATABASE_URL`: the Supabase connection string.
   - `APP_PASSWORD`: the password you'll sign in with. Online, the app refuses to start without one.
4. Open the URL Render gives you (something like `https://dew-habits.onrender.com`), sign in, then on your phone use **Share → Add to Home Screen** for an app icon and full-screen view.

**Free tier sleep.** Render's free service stops after about 15 minutes without visits. The next visit takes 30 to 60 seconds to wake it. Nothing is lost. Supabase pauses a free project after a week with no database activity; if that happens, press **Restore** in the Supabase dashboard.

**Laptop and phone, same data.** Put the same `DATABASE_URL` in a `.env` file on your laptop (copy `.env.example`). The local app and the Render app then share one database. Live updates reach the browsers and agents connected to the same server right away; a tab connected to the other server catches up when you switch back to it.

## Connect AI agents

Open **Settings → AI agents** in the app. It shows your agent token and ready-to-copy setup for each kind of client, filled in with the right address.

- **Claude Code:**
  ```sh
  claude mcp add --transport http dew https://YOUR-APP/mcp --header "Authorization: Bearer YOUR_TOKEN"
  ```
  Or use the `.mcp.json` in this folder, which reads two environment variables: `DEW_MCP_URL` (defaults to `http://localhost:8787/mcp`) and `DEW_AGENT_TOKEN`.
- **Claude.ai, Claude Desktop and other apps:** add a custom connector with the URL `https://YOUR-APP/mcp/YOUR_TOKEN`. The token is in the path because these apps can't send headers. Use the Render address; claude.ai can't reach `localhost`.
- **Anything else:** the REST API under `/api` accepts `Authorization: Bearer YOUR_TOKEN`. For example `curl -H "Authorization: Bearer YOUR_TOKEN" https://YOUR-APP/api/day/today`.

The token works like a password for your data. If it leaks, press **Rotate** in Settings; every agent then needs the new one. When an agent changes something you see a toast, and you hear it if sound is on.

### What agents can do

| Area | Tools |
|---|---|
| Days | `get_today`, `get_day`, `get_days` |
| Insights | `get_stats` (week, month, quarter, year, last 7/30/90/365 days, all time) |
| Habits | `list_habits`, `create_habit`, `update_habit`, `archive_habit`, `delete_habit`, `reorder_habits` |
| Logging | `check_habit`, `log_amount`, `set_sleep` |
| Zen | `get_focus_sessions`, `log_focus_session`, `delete_focus_session` |
| Journal | `read_journal`, `write_journal` (append or replace), `search_journal` |
| Pages | `list_pages`, `read_page`, `create_page`, `update_page`, `delete_page` |
| Settings | `get_settings`, `update_settings` |

Dates can be given as `YYYY-MM-DD`, `today`, `yesterday` or `tomorrow`. Habits can be named instead of using their id. `delete_habit` needs `confirm: true` and erases history; `archive_habit` keeps it. `get_day` and `get_days` include the day's deep work minutes; Zen lengths, sounds and volumes are in `update_settings`.

If you're writing in the journal when an agent appends to the same page, its text is added below yours. If an agent rewrites the page while you're typing, saving pauses and the app asks whether to keep your version or theirs.

## Keyboard

On a day: `←` and `→` change day, `T` goes to today, `1`–`9` check a habit. In Zen, `Space` starts and pauses. In the journal, type `/` for blocks. On a phone, swipe left and right to change day.

## Backup

**Settings → Data** exports everything (habits, entries, sleep, Zen sessions, journal and pages) as one JSON file, and imports it back. Importing replaces what's there.

## Settings reference

All optional on a laptop. See `.env.example`.

| Variable | What it does |
|---|---|
| `DATABASE_URL` | Postgres connection string. Unset: embedded database in `data/pglite`. |
| `APP_PASSWORD` | Sign-in password. Required when running on Render or with `NODE_ENV=production`. |
| `AGENT_TOKEN` | Pin the agent token. Unset: one is generated and kept in the database. |
| `SESSION_SECRET` | Signs sign-in cookies. Unset: generated and kept in the database. |
| `PORT` | Port to listen on. Default 8787. |
| `PGLITE_DIR` | Where the embedded database lives. Default `data/pglite`. |

## How it's put together

- `server/`: Express 5. `service.ts` holds all the logic; `index.ts` exposes it as a REST API plus live updates (Server-Sent Events); `mcp.ts` exposes the same operations as MCP tools; `db.ts` picks Postgres or embedded PGlite.
- `shared/`: types, date maths and the stats engine, used by both server and browser so the numbers agents see match the charts.
- `web/`: React 19 with Vite. `views/` are the screens, `components/` the pieces (charts, check circles and rings, the TipTap journal editor, the rain), `lib/` the store, router, wallpaper colours, glass refraction, sound synthesis, the Zen timer (`zen.ts`) and its rain and recitation (`ambience.ts`, `quran.ts`).

`npm run typecheck` checks the whole project.
