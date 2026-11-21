import { ALERT_CHOICES, CHECK_MINUTES } from '../worker/thresholds';
import { ago, esc, whenAt } from './render';
import type { Alerts } from './stats';

// The alert's section on the numbers screen, and this browser's side of a
// push: asking permission, subscribing, and reading what it is subscribed to.
// The worker holds the number and the devices (worker/alerts.ts), and the
// browser holds its own subscription, so the page keeps nothing.
// specs/alerts.spec.md, "The alert on the numbers screen".

/**
 * Whether this browser gets the alert. `install` is an iPhone's Safari tab,
 * which can't subscribe until pulse is on the home screen.
 */
export type Push = 'on' | 'off' | 'denied' | 'install' | 'unsupported';

export interface AlertView {
  alerts: Alerts | null;
  push: Push;
  busy: boolean; // a tap is still at the worker
  said: string;  // what the last tap came to, or why the alert couldn't load
}

const CANT: Partial<Record<Push, string>> = {
  denied: 'Notifications are off for pulse on this device. Its settings have the switch.',
  install: 'Add pulse to the home screen to turn the alert on for this phone: Safari’s share button, then Add to Home Screen.',
  unsupported: 'This browser can’t take a push.',
};

const count = (n: number, one: string) => `${n.toLocaleString('en-US')} ${one}${n === 1 ? '' : 's'}`;

function foot(a: Alerts, now: Date): string {
  if (a.devices === 0) return 'No device gets it yet, so nothing is checked.';
  const gets = `${count(a.devices, 'device')} get${a.devices === 1 ? 's' : ''} it.`;
  if (a.checkedAt === null || a.count === null) return `${gets} The worker checks every ${CHECK_MINUTES} minutes, and hasn’t yet.`;
  const last = a.alertedAt === null || a.alertedCount === null ? 'No alert yet.'
    : `Last alert ${whenAt(Date.parse(a.alertedAt), now)}, at ${a.alertedCount.toLocaleString('en-US')}.`;
  const refused = a.refused ? ` The last alert reached no device: ${a.refused}.` : '';
  return `Checked ${ago(a.checkedAt, now)}: ${count(a.count, 'visitor')} in the last hour. ${last}${refused} ${gets}`;
}

export function renderAlert(view: AlertView, now: Date = new Date()): string {
  const { alerts: a, push } = view;
  const said = view.said ? `<p class="said">${esc(view.said)}</p>` : '';
  if (!a) {
    return `<section class="list alert">
    <header><h2>Alert</h2><span class="state"></span></header>
    ${said || '<div class="empty">loading…</div>'}
  </section>`;
  }
  const off = view.busy ? ' disabled' : '';
  const choices = [...new Set([...ALERT_CHOICES, a.n])].sort((x, y) => x - y);
  const act = (name: string, label: string) => `<button type="button" data-alert="${name}"${off}>${label}</button>`;
  const acts = a.key === null ? '<p class="cant">The worker has no push key yet. The README’s Setup has the two commands.</p>'
    : push === 'on' ? `<nav class="paths acts">${act('test', 'send a test')}${act('off', 'turn off here')}</nav>`
    : push === 'off' ? `<nav class="paths acts">${act('on', 'notify me here')}</nav>`
    : `<p class="cant">${CANT[push]}</p>`;
  return `<section class="list alert">
    <header><h2>Alert</h2><span class="state${push === 'on' ? ' on' : ''}">${push === 'on' ? 'on here' : 'off here'}</span></header>
    <p class="says">A notification when <b>${a.n.toLocaleString('en-US')}</b> or more visitors came in the last hour, on every site together.</p>
    <nav class="paths" aria-label="the alert is at">${choices.map((n) =>
      `<button type="button" data-alert-at="${n}" class="${n === a.n ? 'on' : ''}" aria-pressed="${n === a.n}"${off}>${n}</button>`).join('')}</nav>
    ${acts}
    ${said}
    <p class="foot">${esc(foot(a, now))}</p>
  </section>`;
}

// ---------------------------------------------------------------------------
// This browser's subscription
// ---------------------------------------------------------------------------

const SERVICE_WORKER = `${import.meta.env.BASE_URL}sw.js`;

const toBase64Url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromBase64Url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** The worker's key a subscription was made with, as the worker prints its own. */
export function keyOf(subscription: PushSubscription): string | null {
  const key = subscription.options.applicationServerKey;
  return key ? toBase64Url(new Uint8Array(key)) : null;
}

/**
 * What this browser can do and has done. It registers the service worker as
 * it looks, so a later tap finds one ready. An iPhone has no PushManager
 * until pulse runs from the home screen, which `navigator.standalone` says.
 */
export async function readPush(): Promise<{ push: Push; subscription: PushSubscription | null }> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    const inSafariOnIos = (navigator as { standalone?: boolean }).standalone === false;
    return { push: inSafariOnIos ? 'install' : 'unsupported', subscription: null };
  }
  if (Notification.permission === 'denied') return { push: 'denied', subscription: null };
  const registration = await navigator.serviceWorker.register(SERVICE_WORKER);
  const subscription = await registration.pushManager.getSubscription();
  return { push: subscription ? 'on' : 'off', subscription };
}

/**
 * Asks permission and subscribes, in the tap that called it, which iOS
 * requires. Null when the answer was no. A subscription made with another key
 * is replaced, since the worker can't send to it.
 */
export async function subscribe(key: string): Promise<PushSubscription | null> {
  if (await Notification.requestPermission() !== 'granted') return null;
  const { pushManager } = await navigator.serviceWorker.ready;
  const held = await pushManager.getSubscription();
  if (held && keyOf(held) === key) return held;
  await held?.unsubscribe();
  return pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromBase64Url(key) });
}
