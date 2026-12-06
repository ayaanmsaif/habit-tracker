import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Check, Copy, Download, Eye, EyeOff, Link2, LogOut, MapPin, RotateCcw, Unlink, Upload } from 'lucide-react';
import { useStore } from '../lib/store.ts';
import { api } from '../lib/api.ts';
import { useSkyStore } from '../lib/sky.ts';
import { CALTRACK_CONNECT_URL, useCalTrack } from '../lib/caltrack.ts';
import { sound } from '../lib/sound.ts';
import { fmt } from '../lib/format.ts';
import { Segmented, Slider, Switch } from '../components/Controls.tsx';

function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="icon-btn sm"
      aria-label={label}
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1400);
      }}
    >
      {done ? <Check /> : <Copy />}
    </button>
  );
}

function Snippet({ title, text, shown }: { title: string; text: string; shown: string }) {
  return (
    <div style={{ display: 'grid', gap: 6, width: '100%' }}>
      <div className="row small muted">
        <span>{title}</span>
        <span className="spacer" />
        <CopyButton text={text} label={`Copy: ${title}`} />
      </div>
      <div className="code">{shown}</div>
    </div>
  );
}

function CalTrackSection() {
  const connected = useCalTrack((s) => s.connected);
  const connectedAt = useCalTrack((s) => s.connectedAt);
  const appUrl = useCalTrack((s) => s.appUrl);
  const loadStatus = useCalTrack((s) => s.loadStatus);
  const disconnect = useCalTrack((s) => s.disconnect);
  const toast = useStore((s) => s.toast);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  return (
    <section className="glass" aria-label="CalTrack">
      <div className="setting">
        <div className="text">
          <div>CalTrack</div>
          <div className="d">
            {connected
              ? `Today shows the calories you've logged in CalTrack. Linked ${connectedAt ? fmt.full(connectedAt.slice(0, 10)) : ''}.`
              : 'Link your CalTrack account to see the calories you have eaten on Today.'}
          </div>
        </div>
        {connected ? (
          <>
            <a className="btn" href={appUrl} target="_blank" rel="noopener noreferrer">
              <ArrowUpRight /> Open CalTrack
            </a>
            {confirm ? (
              <>
                <button
                  className="btn danger"
                  onClick={async () => {
                    setConfirm(false);
                    try {
                      await disconnect();
                      toast('CalTrack unlinked');
                    } catch (err) {
                      toast(err instanceof Error ? err.message : 'Could not unlink CalTrack', 'error');
                    }
                  }}
                >
                  Unlink
                </button>
                <button className="btn" onClick={() => setConfirm(false)}>
                  Cancel
                </button>
              </>
            ) : (
              <button className="btn" onClick={() => setConfirm(true)}>
                <Unlink /> Unlink
              </button>
            )}
          </>
        ) : (
          connected === false && (
            <a className="btn primary" href={CALTRACK_CONNECT_URL}>
              <Link2 /> Connect
            </a>
          )
        )}
      </div>
    </section>
  );
}

function hourLabel(h: number) {
  const d = new Date();
  d.setHours(Math.floor(h), Math.round((h % 1) * 60), 0, 0);
  return fmt.time(d);
}

export function SettingsView() {
  const settings = useStore((s) => s.settings);
  const [volume, setVolume] = useState(settings.volume);
  useEffect(() => setVolume(settings.volume), [settings.volume]);
  const update = useStore((s) => s.updateSettings);
  const toast = useStore((s) => s.toast);
  const load = useStore((s) => s.load);
  const signOut = useStore((s) => s.signOut);
  const passwordRequired = useStore((s) => s.passwordRequired);
  const sky = useSkyStore((s) => s.sky);
  const preview = useSkyStore((s) => s.previewHour);
  const setPreview = useSkyStore((s) => s.setPreviewHour);
  const [token, setToken] = useState<string | null>(null);
  const [tokenFromEnv, setTokenFromEnv] = useState(false);
  const [reveal, setReveal] = useState(false);
  const [confirmRotate, setConfirmRotate] = useState(false);
  const [locating, setLocating] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const playing = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    api
      .get<{ token: string; fromEnv: boolean }>('/api/agent')
      .then((r) => {
        setToken(r.token);
        setTokenFromEnv(r.fromEnv);
      })
      .catch(() => setToken(null));
  }, []);

  // Leave preview mode when the page closes.
  useEffect(
    () => () => {
      if (playing.current) clearInterval(playing.current);
      setPreview(null);
    },
    [setPreview],
  );

  const playDay = () => {
    if (playing.current) clearInterval(playing.current);
    let h = 4;
    setPreview(h);
    playing.current = setInterval(() => {
      h += 0.25;
      if (h > 23.75) {
        clearInterval(playing.current!);
        playing.current = null;
        setPreview(null);
        return;
      }
      setPreview(h);
    }, 90);
  };

  const origin = location.origin;
  const mask = (t: string) => (reveal ? t : t.slice(0, 4) + '•'.repeat(Math.max(0, t.length - 4)));

  return (
    <div className="page">
      <header className="view-head">
        <h1 className="view-title">Settings</h1>
      </header>

      <div className="stack">
        <section className="glass" aria-label="Appearance">
          <div className="setting">
            <div className="text">
              <div>Theme</div>
              <div className="d">
                {settings.theme === 'auto'
                  ? `Follows the sun: ${sky?.phase ?? ''}${sky?.sunrise && sky?.sunset ? ` · sunrise ${fmt.time(sky.sunrise)}, sunset ${fmt.time(sky.sunset)}` : ''}`
                  : 'Fixed'}
              </div>
            </div>
            <Segmented
              label="Theme"
              value={settings.theme}
              onChange={(theme) => void update({ theme })}
              options={[
                { value: 'auto', label: 'Auto' },
                { value: 'light', label: 'Light' },
                { value: 'dark', label: 'Dark' },
              ]}
            />
          </div>
          {settings.theme === 'auto' && (
            <>
              <div className="setting">
                <div className="text">
                  <div>Preview the day</div>
                  <div className="d">{preview == null ? 'Drag to see the sky at another hour' : hourLabel(preview)}</div>
                </div>
                <div className="row" style={{ flex: '1 1 260px' }}>
                  <Slider
                    min={0}
                    max={23.75}
                    step={0.25}
                    value={preview ?? new Date().getHours() + new Date().getMinutes() / 60}
                    onChange={setPreview}
                    label="Preview hour"
                  />
                  <button className="btn" style={{ height: 34 }} onClick={playDay}>
                    Play
                  </button>
                  {preview != null && (
                    <button className="icon-btn" aria-label="Back to now" onClick={() => setPreview(null)}>
                      <RotateCcw />
                    </button>
                  )}
                </div>
              </div>
              <div className="setting">
                <div className="text">
                  <div>Location for sunrise and sunset</div>
                  <div className="d">
                    {settings.latitude != null && settings.longitude != null
                      ? `${settings.latitude.toFixed(2)}, ${settings.longitude.toFixed(2)}`
                      : 'Estimated from your time zone'}
                  </div>
                </div>
                <button
                  className="btn"
                  disabled={locating}
                  onClick={() => {
                    if (!navigator.geolocation) return toast('This browser cannot share a location', 'error');
                    setLocating(true);
                    navigator.geolocation.getCurrentPosition(
                      (pos) => {
                        setLocating(false);
                        // Two decimals (about 1 km) is plenty for the sun.
                        void update({ latitude: Math.round(pos.coords.latitude * 100) / 100, longitude: Math.round(pos.coords.longitude * 100) / 100 });
                      },
                      () => {
                        setLocating(false);
                        toast('Location was not shared', 'error');
                      },
                      { timeout: 10_000 },
                    );
                  }}
                >
                  <MapPin /> {locating ? 'Locating…' : 'Use my location'}
                </button>
                {settings.latitude != null && (
                  <button className="btn" onClick={() => void update({ latitude: null, longitude: null })}>
                    Forget
                  </button>
                )}
              </div>
            </>
          )}
        </section>

        <section className="glass" aria-label="Sound and calendar">
          <div className="setting">
            <div className="text">
              <div>Sounds</div>
              <div className="d">Droplets when you check a habit, a chord for a perfect day</div>
            </div>
            <Switch checked={settings.sound} onChange={(v) => void update({ sound: v })} label="Sounds" />
          </div>
          {settings.sound && (
            <div className="setting">
              <div className="text">
                <div>Volume</div>
              </div>
              <div className="row" style={{ flex: '1 1 260px' }}>
                <Slider
                  min={0}
                  max={1}
                  step={0.05}
                  value={volume}
                  onChange={setVolume}
                  onCommit={(v) => {
                    void update({ volume: v });
                    setTimeout(() => sound.drop(3), 30);
                  }}
                  label="Volume"
                />
                <button className="btn" style={{ height: 34 }} onClick={() => sound.drop(4)}>
                  Drop
                </button>
                <button className="btn" style={{ height: 34 }} onClick={() => sound.perfect()}>
                  Chord
                </button>
              </div>
            </div>
          )}
          <div className="setting">
            <div className="text">
              <div>Week starts on</div>
            </div>
            <Segmented
              label="Week starts on"
              value={settings.weekStart}
              onChange={(weekStart) => void update({ weekStart })}
              options={[
                { value: 1, label: 'Monday' },
                { value: 0, label: 'Sunday' },
              ]}
            />
          </div>
        </section>

        <section className="glass" aria-label="AI agents">
          <div className="setting">
            <div className="text">
              <div>AI agents</div>
              <div className="d">
                Claude and other agents can read and change your habits, sleep, journal and pages through MCP. Anyone with this token has full access, so
                keep it private.
              </div>
            </div>
          </div>
          {token ? (
            <>
              <div className="setting">
                <div className="row" style={{ width: '100%' }}>
                  <span className="small muted">Token</span>
                  <span className="code" style={{ width: 'auto', flex: 1 }}>
                    {mask(token)}
                  </span>
                  <button className="icon-btn sm" aria-label={reveal ? 'Hide token' : 'Show token'} onClick={() => setReveal((v) => !v)}>
                    {reveal ? <EyeOff /> : <Eye />}
                  </button>
                  <CopyButton text={token} label="Copy token" />
                </div>
              </div>
              <div className="setting">
                <Snippet
                  title="Claude Code (run in a terminal)"
                  text={`claude mcp add --transport http dew ${origin}/mcp --header "Authorization: Bearer ${token}"`}
                  shown={`claude mcp add --transport http dew ${origin}/mcp --header "Authorization: Bearer ${mask(token)}"`}
                />
              </div>
              <div className="setting">
                <Snippet
                  title="Claude.ai, Claude Desktop and other apps (add as a custom connector URL)"
                  text={`${origin}/mcp/${token}`}
                  shown={`${origin}/mcp/${mask(token)}`}
                />
              </div>
              <div className="setting">
                <Snippet
                  title="REST API (any script or agent)"
                  text={`curl -H "Authorization: Bearer ${token}" ${origin}/api/snapshot`}
                  shown={`curl -H "Authorization: Bearer ${mask(token)}" ${origin}/api/snapshot`}
                />
              </div>
              {!tokenFromEnv && (
                <div className="setting">
                  <div className="text">
                    <div>New token</div>
                    <div className="d">Agents using the old one lose access.</div>
                  </div>
                  {confirmRotate ? (
                    <>
                      <button
                        className="btn danger"
                        onClick={async () => {
                          const r = await api.post<{ token: string }>('/api/agent/rotate');
                          setToken(r.token);
                          setConfirmRotate(false);
                          toast('New agent token created');
                        }}
                      >
                        Replace token
                      </button>
                      <button className="btn" onClick={() => setConfirmRotate(false)}>
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button className="btn" onClick={() => setConfirmRotate(true)}>
                      <RotateCcw /> Replace
                    </button>
                  )}
                </div>
              )}
            </>
          ) : (
            <div className="setting muted small">The token is only shown to the signed-in owner.</div>
          )}
        </section>

        <CalTrackSection />

        <section className="glass" aria-label="Data">
          <div className="setting">
            <div className="text">
              <div>Backup</div>
              <div className="d">Everything in one JSON file: habits, history, sleep, journal and pages.</div>
            </div>
            <a className="btn" href="/api/export" download>
              <Download /> Export
            </a>
            <button className="btn" onClick={() => fileRef.current?.click()}>
              <Upload /> Import
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              hidden
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                if (!confirm('Importing replaces everything currently in the app with the backup. Continue?')) return;
                try {
                  await api.post('/api/import', JSON.parse(await file.text()));
                  await load();
                  toast('Backup imported');
                } catch (err) {
                  toast(err instanceof Error ? err.message : 'Import failed', 'error');
                }
              }}
            />
          </div>
          {passwordRequired && (
            <div className="setting">
              <div className="text">
                <div>Sign out on this device</div>
              </div>
              <button className="btn" onClick={() => void signOut()}>
                <LogOut /> Sign out
              </button>
            </div>
          )}
        </section>

        <section className="glass" aria-label="Keyboard shortcuts">
          <div className="setting">
            <div className="text">
              <div>Keyboard</div>
              <div className="d">On a day: ← and → change day, T goes to today, 1–9 check a habit. In the journal, type / for blocks.</div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
