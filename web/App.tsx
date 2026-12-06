import { lazy, Suspense, useEffect, useState } from 'react';
import { MotionConfig } from 'motion/react';
import { useStore } from './lib/store.ts';
import { useRoute } from './lib/router.ts';
import { localToday } from '../shared/dates.ts';
import type { ChangeEvent } from '../shared/types.ts';
import { Sky } from './components/Sky.tsx';
import { Rain } from './components/Rain.tsx';
import { startZenEngine } from './lib/zen.ts';
import { useCalTrack } from './lib/caltrack.ts';
import { Nav } from './components/Nav.tsx';
import { Toasts } from './components/Controls.tsx';
import { Celebration } from './components/Celebration.tsx';
import { AppMark } from './components/Rings.tsx';
import { DayView } from './views/DayView.tsx';
import { HabitsView } from './views/HabitsView.tsx';

const InsightsView = lazy(() => import('./views/InsightsView.tsx').then((m) => ({ default: m.InsightsView })));
const JournalView = lazy(() => import('./views/JournalView.tsx').then((m) => ({ default: m.JournalView })));
const ZenView = lazy(() => import('./views/ZenView.tsx').then((m) => ({ default: m.ZenView })));
const SettingsView = lazy(() => import('./views/SettingsView.tsx').then((m) => ({ default: m.SettingsView })));

function Login() {
  const signIn = useStore((s) => s.signIn);
  const [pw, setPw] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="center-screen">
      <div className="login glass lens">
        <AppMark size={60} />
        <h1>Dew</h1>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              await signIn(pw);
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Could not sign in');
            } finally {
              setBusy(false);
            }
          }}
        >
          <input className="input" type="password" autoFocus placeholder="Password" value={pw} onChange={(e) => setPw(e.target.value)} aria-label="Password" />
          <button className="btn primary" disabled={busy || !pw}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
          {error && <div className="error-text">{error}</div>}
        </form>
      </div>
    </div>
  );
}

function Shell() {
  const route = useRoute();
  const onRemoteChange = useStore((s) => s.onRemoteChange);
  const setToday = useStore((s) => s.setToday);
  const load = useStore((s) => s.load);

  // The Zen timer runs whichever screen is open.
  useEffect(() => startZenEngine(), []);

  // Coming back from CalTrack's sign-in (see server/caltrack.ts).
  useEffect(() => {
    const result = new URLSearchParams(location.search).get('caltrack');
    if (!result) return;
    history.replaceState(null, '', location.pathname + location.hash);
    const { toast } = useStore.getState();
    if (result === 'connected') {
      toast('CalTrack linked');
      void useCalTrack.getState().loadStatus();
    } else if (result === 'denied') toast('CalTrack was not linked');
    else if (result === 'unreachable') toast("Couldn't reach CalTrack. It may be waking up, so try again in a minute.", 'error');
    else toast("Couldn't finish linking CalTrack. Try again from Settings.", 'error');
  }, []);

  // Live updates from agents and other devices.
  useEffect(() => {
    let es: EventSource | null = null;
    let retry: ReturnType<typeof setTimeout>;
    const connect = () => {
      es = new EventSource('/api/events');
      es.onmessage = (m) => {
        try {
          onRemoteChange(JSON.parse(m.data) as ChangeEvent);
        } catch {
          /* ignore */
        }
      };
      es.onerror = () => {
        es?.close();
        retry = setTimeout(connect, 5000);
      };
    };
    connect();
    return () => {
      es?.close();
      clearTimeout(retry);
    };
  }, [onRemoteChange]);

  // Roll over at midnight, and refresh when coming back to the tab (another device may have changed things).
  useEffect(() => {
    const id = setInterval(() => setToday(localToday()), 30_000);
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        setToday(localToday());
        void load();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [setToday, load]);

  let view: React.ReactNode;
  switch (route.view) {
    case 'day':
      view = <DayView dateParam={route.date} />;
      break;
    case 'insights':
      view = <InsightsView />;
      break;
    case 'zen':
      view = <ZenView />;
      break;
    case 'journal':
      view = <JournalView pageId={route.pageId} />;
      break;
    case 'habits':
      view = <HabitsView />;
      break;
    case 'settings':
      view = <SettingsView />;
      break;
  }

  return (
    <div className="app">
      <Nav route={route} />
      <main className="main">
        <Suspense fallback={null}>{view}</Suspense>
      </main>
      <Toasts />
      <Celebration />
    </div>
  );
}

export function App() {
  const status = useStore((s) => s.status);
  const error = useStore((s) => s.error);
  const boot = useStore((s) => s.boot);

  useEffect(() => {
    void boot();
  }, [boot]);

  return (
    <MotionConfig reducedMotion="user">
      <Sky />
      <Rain />
      {status === 'ready' && <Shell />}
      {status === 'signin' && <Login />}
      {status === 'error' && (
        <div className="center-screen">
          <div className="login glass lens">
            <h1>Can't reach the server</h1>
            <p className="muted">{error}</p>
            <button className="btn primary" onClick={() => void boot()}>
              Try again
            </button>
          </div>
        </div>
      )}
    </MotionConfig>
  );
}
