import { describe, expect, it } from 'vitest';
import { renderAlert, type AlertView } from './alerts';
import type { Alerts } from './stats';

const NOW = new Date('2026-11-21T21:03:00');
const alerts: Alerts = {
  v: 1, key: 'BKey', n: 25, devices: 1,
  checkedAt: new Date(NOW.getTime() - 3 * 60_000).toISOString(), count: 7,
  alertedAt: new Date('2026-11-17T21:00:00').toISOString(), alertedCount: 61, refused: null,
};
const drawn = (view: Partial<AlertView>) => renderAlert({ alerts, push: 'on', busy: false, said: '', ...view }, NOW);
const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('the alert\'s section', () => {
  it('says what the alert is at, what the last check found, and the last alert', () => {
    const section = text(drawn({}));
    expect(section).toContain('A notification when 25 or more visitors came in the last hour');
    expect(section).toContain('Checked 3m ago: 7 visitors in the last hour. Last alert Tue 9p, at 61. 1 device gets it.');
    expect(section).toContain('on here');
  });

  it('lights the choice the alert is at, and shows an n that isn\'t one of the choices', () => {
    expect(drawn({})).toContain('data-alert-at="25" class="on"');
    expect(drawn({ alerts: { ...alerts, n: 40 } })).toContain('data-alert-at="40" class="on"');
  });

  it('offers a test and a way off when this browser gets it, and a way on when it doesn\'t', () => {
    expect(drawn({ push: 'on' })).toContain('data-alert="test"');
    expect(drawn({ push: 'on' })).toContain('data-alert="off"');
    expect(drawn({ push: 'off' })).toContain('data-alert="on"');
    expect(drawn({ push: 'off' })).not.toContain('data-alert="test"');
  });

  it('says why this browser can\'t, with no button to try', () => {
    expect(text(drawn({ push: 'install' }))).toContain('Add pulse to the home screen');
    expect(text(drawn({ push: 'denied' }))).toContain('Notifications are off for pulse');
    expect(drawn({ push: 'install' })).not.toContain('data-alert="on"');
    expect(text(drawn({ alerts: { ...alerts, key: null }, push: 'off' }))).toContain('The worker has no push key yet');
  });

  it('says nothing is checked while no device gets it', () => {
    expect(text(drawn({ alerts: { ...alerts, devices: 0 }, push: 'off' }))).toContain('No device gets it yet, so nothing is checked.');
  });

  it('says what the push service answered when an alert reached no device', () => {
    expect(text(drawn({ alerts: { ...alerts, refused: '403 BadJwtToken' } }))).toContain('The last alert reached no device: 403 BadJwtToken.');
  });

  it('dims its buttons while a tap is at the worker, and says what a tap came to', () => {
    expect(drawn({ busy: true })).toContain('data-alert="test" disabled');
    expect(text(drawn({ said: 'Sent. It should be on this device in a few seconds.' }))).toContain('Sent.');
  });
});
