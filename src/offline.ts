// Keeps a copy of the game on the phone, so it opens at once, with or without a signal.
// This file puts copies away. `public/sw.js` hands them out.

const PREFIX = 'slack-water-';
/** The game's address without anything after it. */
const HOME = new URL('./', document.baseURI).href;

/** Which version is running: the first letters of its file's name, which change whenever the code does. */
export const VERSION = /index-(\w{4})/.exec(import.meta.url)?.[1] ?? 'dev';

/** Put the newest version away for next time. True if that replaced an older one. */
export async function fetchNewest(): Promise<boolean> {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return false;
  try {
    await navigator.serviceWorker.register(`${HOME}sw.js`);
    const response = await fetch(HOME, { cache: 'no-cache' });
    if (!response.ok) return false;
    const html = await response.text();
    const kept = await caches.match(HOME);
    if (kept && (await kept.text()) === html) return false;
    await putAway(html);
    return kept !== undefined;
  } catch {
    // No signal. What's already on the phone will do.
    return false;
  }
}

async function putAway(html: string): Promise<void> {
  const files = [...html.matchAll(/(?:src|href)="(\.\/[^"]+)"/g)].map(([, path]) => new Request(new URL(path!, HOME), { cache: 'no-cache' }));
  const name = `${PREFIX}${Date.now()}`;
  const cache = await caches.open(name);
  try {
    await cache.addAll(files);
    // The page itself goes in last. Until it's there the old version is still the one that opens.
    await cache.put(HOME, new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
  } catch (problem) {
    await caches.delete(name);
    throw problem;
  }
  for (const other of await caches.keys()) if (other.startsWith(PREFIX) && other !== name) await caches.delete(other);
}

/** Chrome's own event, which TypeScript doesn't know about. */
interface InstallOffer extends Event {
  prompt(): Promise<unknown>;
}

/** Show the button only while Chrome is willing to install the game. */
export function offerInstall(button: HTMLButtonElement): void {
  let offer: InstallOffer | null = null;
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    offer = event as InstallOffer;
    button.hidden = false;
  });
  window.addEventListener('appinstalled', () => (button.hidden = true));
  button.addEventListener('click', () => {
    void offer?.prompt();
    button.hidden = true;
  });
}
