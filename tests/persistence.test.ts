import Database from 'better-sqlite3';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openPersistence, restoreBackup, type Persistence } from '../src';
import { migrate } from '../src/database';
import { migrations } from '../src/migrations';

let dir: string, file: string, p: Persistence;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'bx-')); file = join(dir, 'app.db'); p = openPersistence(file); });
afterEach(() => { p.close(); rmSync(dir, { recursive: true, force: true }); });

const add = (name = 'Ali', phone = '0300 1234567') => p.contacts.create({ name, phone });
const grant = (contactId: string) => p.consent.record({ contactId, type: 'granted', source: 'form' });
const code = (c: string) => expect.objectContaining({ code: c });
function ready() {
  const c = add(); grant(c.id);
  const list = p.lists.create({ name: 'VIP' }); p.lists.addContacts(list.id, [c.id]);
  const k = p.campaigns.create({ name: 'New year', body: 'Hello', listId: list.id });
  p.campaigns.snapshotRecipients(k.id);
  p.campaigns.setStatus(k.id, 'processing');
  return { c, k, r: p.campaigns.recipients(k.id)[0]! };
}
const queued = (recipientId: string) => {
  const q = p.messages.createQueued(recipientId, 'mock');
  if (!q.ok) throw new Error(q.reason);
  return q.message;
};

describe('database', () => {
  it('initializes, reopens and keeps data', () => {
    add(); p.close(); p = openPersistence(file);
    expect(p.contacts.search().total).toBe(1);
  });
  it('rejects newer or altered databases', () => {
    p.close();
    const raw = new Database(file);
    raw.prepare('INSERT INTO schema_migrations VALUES (99,?,?,?)').run('x', 'x', 'x');
    expect(() => openPersistence(file)).toThrow('newer');
    raw.exec(`DELETE FROM schema_migrations WHERE version=99; UPDATE schema_migrations SET checksum='x' WHERE version=1`);
    expect(() => openPersistence(file)).toThrow('changed');
    raw.close();
  });
  it('rolls back a failed migration and backs up first', () => {
    const raw = new Database(file);
    expect(() => migrate(raw, file, [...migrations, { version: 6, name: 'bad', sql: 'CREATE TABLE t(a); nonsense;' }])).toThrow('failed');
    expect(raw.prepare(`SELECT 1 FROM sqlite_master WHERE name='t'`).get()).toBeUndefined();
    expect(readdirSync(dir).some((f) => f.includes('pre-migration'))).toBe(true);
    raw.close();
  });
  it('backs up and restores', async () => {
    add(); const copy = join(dir, 'copy.db');
    await p.backup(copy);
    await expect(p.backup(copy)).rejects.toEqual(code('CONFLICT'));
    add('Sara', '03111111111'); p.close();
    expect(restoreBackup(copy, file)).not.toBeNull();
    p = openPersistence(file);
    expect(p.contacts.search().total).toBe(1);
  });
});

describe('contacts and lists', () => {
  it('normalizes, validates and blocks duplicates', () => {
    expect(add().phoneE164).toBe('+923001234567');
    expect(() => add('B', '+92 300-1234567')).toThrow(code('DUPLICATE'));
    expect(() => add('B', 'abc')).toThrow(code('VALIDATION'));
  });
  it('updates, searches literally and paginates', () => {
    const c = add(); add('Sara', '03111111111');
    expect(p.contacts.update(c.id, { company: 'Acme' }).company).toBe('Acme');
    expect(p.contacts.search({ query: '0300' }).total).toBe(1);
    expect(p.contacts.search({ query: '%' }).total).toBe(0);
    expect(p.contacts.search({ limit: 1, offset: 1 }).items[0]!.name).toBe('Sara');
  });
  it('adds members all or nothing', () => {
    const c = add(), l = p.lists.create({ name: 'VIP' });
    expect(() => p.lists.create({ name: 'vip' })).toThrow(code('DUPLICATE'));
    expect(() => p.lists.addContacts(l.id, [c.id, 'nope'])).toThrow(code('NOT_FOUND'));
    expect(p.lists.findById(l.id)!.memberCount).toBe(0);
    p.lists.addContacts(l.id, [c.id]); p.lists.delete(l.id);
    expect(p.contacts.findById(c.id)).not.toBeNull();
  });
});

describe('consent', () => {
  it('keeps an opt-out through delete, re-import and a later grant', () => {
    const c = add(); grant(c.id);
    expect(p.consent.isEligible(c.id)).toEqual({ eligible: true });
    p.consent.recordOptOut({ phone: '03001234567', source: 'STOP reply' });
    p.contacts.markDeleted(c.id);
    const again = add(); grant(again.id);
    expect(p.consent.isEligible(again.id)).toEqual({ eligible: false, reason: 'opted_out' });
    expect(() => p.consent.record({ contactId: c.id, type: 'opt_in', source: 'call' })).toThrow(code('VALIDATION'));
    p.consent.record({ contactId: c.id, type: 'opt_in', source: 'call', evidence: 'recorded request' });
    expect(p.consent.isEligible(c.id)).toEqual({ eligible: true });
    expect(p.consent.history(c.id)).toHaveLength(4);
  });
  it('does not carry consent to a new number, and history is read only', () => {
    const c = add(); grant(c.id);
    p.contacts.update(c.id, { phone: '03119999999' });
    expect(p.consent.isEligible(c.id)).toEqual({ eligible: false, reason: 'no_consent' });
    const raw = new Database(file);
    expect(() => raw.exec('DELETE FROM consent_events')).toThrow('read only');
    raw.close();
  });
});

describe('campaigns and messages', () => {
  it('enforces status transitions', () => {
    const k = p.campaigns.create({ name: 'x', body: 'y' });
    expect(() => p.campaigns.setStatus(k.id, 'completed')).toThrow(code('CONFLICT'));
    expect(() => p.campaigns.create({ name: 'x' })).toThrow(code('VALIDATION'));
  });
  it('skips ineligible recipients', () => {
    const c = add(), l = p.lists.create({ name: 'L' }); p.lists.addContacts(l.id, [c.id]);
    const k = p.campaigns.create({ name: 'x', body: 'y', listId: l.id });
    expect(p.campaigns.snapshotRecipients(k.id)).toEqual({ pending: 0, skipped: 1 });
  });
  it('blocks a send after opt-out', () => {
    const { c, r } = ready(); const m = queued(r.id);
    p.consent.recordOptOut({ contactId: c.id, source: 'STOP' });
    expect(p.messages.beginSend(m.id)).toEqual({ ok: false, reason: 'opted_out' });
    expect(p.messages.findById(m.id)!.status).toBe('failed');
  });
  it('never sends twice and recovers interrupted sends', () => {
    const { r } = ready(); const m = queued(r.id);
    expect(() => queued(r.id)).toThrow(code('CONFLICT'));
    p.messages.beginSend(m.id);
    expect(() => p.messages.beginSend(m.id)).toThrow(code('CONFLICT'));
    p.close(); p = openPersistence(file);
    expect(p.messages.recoverInterrupted()).toBe(1);
    expect(p.messages.findById(m.id)!.status).toBe('unknown');
  });
  it('ignores repeats and never moves status backwards', () => {
    const { k, r } = ready(); const m = queued(r.id);
    p.messages.beginSend(m.id); p.messages.markSubmitted(m.id, 'w1');
    const ev = (id: string, status: 'sent' | 'read') =>
      p.messages.applyEvent({ provider: 'mock', providerEventId: id, providerMessageId: 'w1', status, occurredAt: new Date().toISOString() });
    expect(ev('e1', 'read')).toBe('applied');
    expect(ev('e1', 'read')).toBe('duplicate');
    ev('e2', 'sent');
    expect(p.messages.statusCounts(k.id)).toEqual({ read: 1 });
    expect(p.messages.list({ campaignId: k.id }).total).toBe(1);
  });
  it('refuses secrets in settings', () => {
    p.settings.set('theme', 'dark');
    expect(p.settings.get('theme')).toBe('dark');
    expect(() => p.settings.set('api_token', 'x')).toThrow(code('VALIDATION'));
  });
});
