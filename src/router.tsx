// Written with Claude (Anthropic) from the Newsroom Pulse team’s prompts; reviewed and tested by the team. See README › AI attribution.
// A very small router: four routes don't need a library.
//   /            Newsroom Map (EIC view)
//   /story/:id   same view with that story's clipping open
//   /person/:id  same view with that person's panel open
//   /new         same view with a blank story to fill in (editors)
//   /styles      style guide
//   /hello       "Hello world" from the database
// Set VITE_ROUTER=hash to keep the route in the URL hash instead (#styles,
// #story-<id>), for static hosts without rewrites.

import { useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from 'react';

const useHash = import.meta.env.VITE_ROUTER === 'hash';

// Hash mode uses plain names: '/story/abc' <-> '#story-abc', '/styles' <-> '#styles'.
function toHash(path: string) {
  if (path === '/' || path === '') return '';
  const m = path.match(/^\/(story|person)\/(.+)$/);
  return m ? `${m[1]}-${m[2]}` : path.replace(/^\//, '');
}
function fromHash(hash: string) {
  const h = hash.replace(/^#\/?/, '');
  if (!h) return '/';
  if (h.startsWith('story-')) return `/story/${h.slice(6)}`;
  if (h.startsWith('person-')) return `/person/${h.slice(7)}`;
  return `/${h}`;
}

function getPath() {
  if (useHash) return fromHash(window.location.hash);
  return window.location.pathname || '/';
}

function subscribe(cb: () => void) {
  window.addEventListener('popstate', cb);
  window.addEventListener('hashchange', cb);
  return () => {
    window.removeEventListener('popstate', cb);
    window.removeEventListener('hashchange', cb);
  };
}

export function usePath() {
  return useSyncExternalStore(subscribe, getPath, () => '/');
}

export function href(path: string) {
  return useHash ? `#${toHash(path)}` : path;
}

export function navigate(path: string, opts: { replace?: boolean } = {}) {
  if (path === getPath()) return;
  if (useHash) {
    const h = toHash(path);
    if (opts.replace) window.location.replace(`#${h}`);
    else if (h) window.location.hash = h;
    else window.history.pushState(null, '', window.location.pathname + window.location.search);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    return;
  }
  if (opts.replace) window.history.replaceState(null, '', path);
  else window.history.pushState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

export function Link({ to, onClick, ...rest }: { to: string } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return (
    <a
      {...rest}
      href={href(to)}
      onClick={(e: MouseEvent<HTMLAnchorElement>) => {
        onClick?.(e);
        if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        navigate(to);
      }}
    />
  );
}
