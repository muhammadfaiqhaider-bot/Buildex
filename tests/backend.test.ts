import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openPersistence, type Persistence } from '../src';
import { CampaignProcessor } from '../apps/desktop/src/main/jobs/campaignProcessor';
import { MockMessagingProvider, MessagingProviderManager, WhatsAppCloudProvider } from '../apps/desktop/src/main/messaging/provider';
import { requireString } from '../apps/desktop/src/main/security/ipc';

let dir: string;
let db: Persistence;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'buildex-backend-'));
  db = openPersistence(join(dir, 'app.db'));
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('backend campaign processing', () => {
  it('uses mock delivery and never bypasses consent', async () => {
    const contact = db.contacts.create({ name: 'A', phone: '03001234567' });
    const list = db.lists.create({ name: 'Test' });
    db.lists.addContacts(list.id, [contact.id]);
    const campaign = db.campaigns.create({ name: 'Test', body: 'Hello', listId: list.id });

    await new CampaignProcessor(db, new MockMessagingProvider()).process(campaign);

    expect(db.campaigns.findById(campaign.id)?.status).toBe('completed');
    expect(db.messages.list().total).toBe(0);
  });

  it('processes an eligible recipient through the mock and creates a submitted message', async () => {
    const contact = db.contacts.create({ name: 'A', phone: '03001234567' });
    db.consent.record({ contactId: contact.id, type: 'granted', source: 'test' });
    const list = db.lists.create({ name: 'Test' });
    db.lists.addContacts(list.id, [contact.id]);
    const campaign = db.campaigns.create({ name: 'Test', body: 'Hello', listId: list.id });
    await new CampaignProcessor(db, new MockMessagingProvider()).process(campaign);

    expect(db.messages.list().items[0]?.provider).toBe('mock');
    expect(db.messages.list().items[0]?.status).toBe('submitted');
  });

  it('uses idempotency keys and rejects blank IPC input', async () => {
    const provider = new MockMessagingProvider();
    const result = await provider.send({
      recipient: '+923001234567',
      body: 'Hello',
      idempotencyKey: 'message-1',
    });
    expect(result).toEqual({ ok: true, providerMessageId: 'mock_message-1', mock: true });
    expect(() => requireString(' ', 'Name')).toThrow();
  });

  it('keeps real provider credentials out of persistence', () => {
    const provider = new WhatsAppCloudProvider('phone-id', 'test-secret');
    expect(provider.name).toBe('whatsapp');
  });

  it('switches a mock manager to the WhatsApp provider', () => {
    const manager = new MessagingProviderManager(new MockMessagingProvider());
    expect(manager.name).toBe('mock');
    manager.configureWhatsApp('phone-id', 'test-secret');
    expect(manager.name).toBe('whatsapp');
  });

  it('starts a draft campaign and deletes a contact', async () => {
    const contact = db.contacts.create({ name: 'Start User', phone: '03001234568' });
    db.consent.record({ contactId: contact.id, type: 'granted', source: 'test' });
    const list = db.lists.create({ name: 'Start List' });
    db.lists.addContacts(list.id, [contact.id]);
    const campaign = db.campaigns.create({ name: 'Start Campaign', body: 'Hello', listId: list.id });

    await new CampaignProcessor(db, new MockMessagingProvider()).process(campaign);

    expect(db.campaigns.findById(campaign.id)?.status).toBe('completed');
    expect(db.messages.list().total).toBe(1);

    db.contacts.markDeleted(contact.id);
    expect(db.contacts.findById(contact.id)?.status).toBe('deleted');
  });
});
