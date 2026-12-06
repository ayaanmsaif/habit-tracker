import { useSyncExternalStore } from 'react';
import { isDateString } from '../../shared/dates.ts';

export type Route =
  | { view: 'day'; date: string | null }
  | { view: 'insights' }
  | { view: 'zen' }
  | { view: 'journal'; pageId: string | null }
  | { view: 'habits' }
  | { view: 'settings' };

export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  switch (parts[0]) {
    case 'day':
      return { view: 'day', date: isDateString(parts[1]) ? parts[1] : null };
    case 'insights':
      return { view: 'insights' };
    case 'zen':
      return { view: 'zen' };
    case 'journal':
      return { view: 'journal', pageId: parts[1] ?? null };
    case 'habits':
      return { view: 'habits' };
    case 'settings':
      return { view: 'settings' };
    default:
      return { view: 'day', date: null };
  }
}

export function href(route: Route): string {
  switch (route.view) {
    case 'day':
      return route.date ? `#/day/${route.date}` : '#/';
    case 'journal':
      return route.pageId ? `#/journal/${route.pageId}` : '#/journal';
    default:
      return `#/${route.view}`;
  }
}

export function navigate(route: Route, replace = false) {
  const h = href(route);
  if (replace) history.replaceState(null, '', h);
  else if (location.hash !== h) location.hash = h;
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

const subscribe = (cb: () => void) => {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
};

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => location.hash);
  return parseRoute(hash);
}
