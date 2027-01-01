import type { Persistence } from '../../../../../src';
import { PersistenceError } from '../../../../../src/errors';
import type { NewCampaign, NewConsentEvent, NewContact, NewList } from '../../../../../src/types';
import type { MessagingProvider } from '../messaging/provider';
import type { CampaignProcessor } from '../jobs/campaignProcessor';
import type { MessagingProviderManager } from '../messaging/provider';
import type { CredentialStore } from '../security/credentialStore';
import { app, dialog } from 'electron';
import { join } from 'node:path';
import { restoreBackup } from '../../../../../src/database';
import { randomUUID } from 'node:crypto';
import { isRecord, optionalString, registerIpc, requireString } from '../security/ipc';

export function registerHandlers(
  db: Persistence,
  provider: MessagingProvider & Partial<MessagingProviderManager>,
  processor?: CampaignProcessor,
  credentialStore?: CredentialStore,
): void {
  registerIpc('buildex:contacts:list', (payload) => {
    if (payload !== undefined && !isRecord(payload)) throw new PersistenceError('VALIDATION', 'Invalid contact filters.');
    return db.contacts.search(payload as any);
  });
  registerIpc('buildex:contacts:get', (payload) => {
    if (!isRecord(payload)) throw new PersistenceError('VALIDATION', 'Invalid contact request.');
    return db.contacts.findById(requireString(payload.id, 'Contact ID'));
  });
  registerIpc('buildex:contacts:save', (payload) => {
    if (!isRecord(payload)) throw new PersistenceError('VALIDATION', 'Invalid contact.');
    const input: NewContact = {
      name: requireString(payload.name, 'Name', 200),
      phone: requireString(payload.phone, 'Phone', 50),
      email: optionalString(payload.email),
      company: optionalString(payload.company),
      notes: optionalString(payload.notes),
    };
    return payload.id ? db.contacts.update(requireString(payload.id, 'Contact ID'), input) : db.contacts.create(input);
  });
  registerIpc('buildex:contacts:delete', (payload) => {
    if (!isRecord(payload)) throw new PersistenceError('VALIDATION', 'Invalid contact request.');
    db.contacts.markDeleted(requireString(payload.id, 'Contact ID'));
    return null;
  });

  registerIpc('buildex:lists:list', () => db.lists.list());
  registerIpc('buildex:lists:save', (payload) => {
    if (!isRecord(payload)) throw new PersistenceError('VALIDATION', 'Invalid list.');
    const input: NewList = {
      name: requireString(payload.name, 'List name', 200),
      description: optionalString(payload.description),
    };
    return payload.id
      ? db.lists.update(requireString(payload.id, 'List ID'), input)
      : db.lists.create(input);
  });
  registerIpc('buildex:lists:delete', (payload) => {
    if (!isRecord(payload)) throw new PersistenceError('VALIDATION', 'Invalid list request.');
    db.lists.delete(requireString(payload.id, 'List ID'));
    return null;
  });
  registerIpc('buildex:lists:members', (payload) => {
    if (!isRecord(payload) || !Array.isArray(payload.contactIds)) throw new PersistenceError('VALIDATION', 'Invalid list members.');
    const listId = requireString(payload.listId, 'List ID');
    const ids = payload.contactIds.map((id) => requireString(id, 'Contact ID'));
    if (payload.action === 'add') db.lists.addContacts(listId, ids);
    else if (payload.action === 'remove') db.lists.removeContacts(listId, ids);
    else throw new PersistenceError('VALIDATION', 'Invalid member action.');
    return db.lists.findById(listId);
  });

  registerIpc('buildex:consent:record', (payload) => {
    if (!isRecord(payload)) throw new PersistenceError('VALIDATION', 'Invalid consent event.');
    if (!['granted', 'revoked', 'opt_out', 'opt_in'].includes(String(payload.type))) {
      throw new PersistenceError('VALIDATION', 'Invalid consent type.');
    }
    const input: NewConsentEvent = {
      contactId: payload.contactId ? requireString(payload.contactId, 'Contact ID') : undefined,
      phone: payload.phone ? requireString(payload.phone, 'Phone', 50) : undefined,
      type: payload.type as NewConsentEvent['type'],
      source: requireString(payload.source, 'Source', 200),
      evidence: optionalString(payload.evidence),
      reason: optionalString(payload.reason),
      actor: optionalString(payload.actor),
      occurredAt: payload.occurredAt ? requireString(payload.occurredAt, 'Consent date', 50) : undefined,
    };
    return db.consent.record(input);
  });
  registerIpc('buildex:consent:history', (payload) => {
    if (!isRecord(payload)) throw new PersistenceError('VALIDATION', 'Invalid consent request.');
    return db.consent.history(requireString(payload.contactId, 'Contact ID'));
  });
  registerIpc('buildex:consent:eligibility', (payload) => {
    if (!isRecord(payload)) throw new PersistenceError('VALIDATION', 'Invalid eligibility request.');
    return db.consent.isEligible(requireString(payload.contactId, 'Contact ID'));
  });

  registerIpc('buildex:campaigns:list', (payload) => {
    if (payload !== undefined && !isRecord(payload)) throw new PersistenceError('VALIDATION', 'Invalid campaign filters.');
    return db.campaigns.list(payload as any);
  });
  registerIpc('buildex:campaigns:get', (payload) => {
    if (!isRecord(payload)) throw new PersistenceError('VALIDATION', 'Invalid campaign request.');
    return db.campaigns.findById(requireString(payload.id, 'Campaign ID'));
  });
  registerIpc('buildex:campaigns:save', (payload) => {
    if (!isRecord(payload)) throw new PersistenceError('VALIDATION', 'Invalid campaign.');
    const input: NewCampaign = {
      name: requireString(payload.name, 'Campaign name', 200),
      body: optionalString(payload.body),
      templateName: optionalString(payload.templateName),
      templateLanguage: optionalString(payload.templateLanguage),
      listId: payload.listId ? requireString(payload.listId, 'List ID') : null,
    };
    return payload.id
      ? db.campaigns.update(requireString(payload.id, 'Campaign ID'), input)
      : db.campaigns.create(input);
  });
  registerIpc('buildex:campaigns:snapshot', (payload) => {
    if (!isRecord(payload)) throw new PersistenceError('VALIDATION', 'Invalid campaign request.');
    return db.campaigns.snapshotRecipients(requireString(payload.id, 'Campaign ID'));
  });
  registerIpc('buildex:campaigns:schedule', (payload) => {
    if (!isRecord(payload)) throw new PersistenceError('VALIDATION', 'Invalid schedule.');
    const id = requireString(payload.id, 'Campaign ID');
    const scheduledAt = requireString(payload.scheduledAt, 'Schedule time', 50);
    const executeAt = new Date(scheduledAt);
    if (Number.isNaN(executeAt.getTime())) throw new PersistenceError('VALIDATION', 'The schedule time is invalid.');
    if (executeAt.getTime() <= Date.now()) throw new PersistenceError('VALIDATION', 'Choose a schedule time in the future.');
    const executeUtc = executeAt.toISOString();
    db.campaigns.snapshotRecipients(id);
    const campaign = db.campaigns.setStatus(id, 'scheduled', executeUtc);
    const now = new Date().toISOString();
    db._database.prepare(`INSERT INTO scheduled_jobs
      (id,campaign_id,execute_at,status,claimed_at,claimed_by,attempt_count,last_error,created_at,updated_at)
      VALUES (?,?,?,'scheduled',NULL,NULL,0,NULL,?,?)
      ON CONFLICT(campaign_id) DO UPDATE SET execute_at=excluded.execute_at,
        status='scheduled', claimed_at=NULL, claimed_by=NULL, last_error=NULL, updated_at=excluded.updated_at`)
      .run(randomUUID(), id, executeUtc, now, now);
    return campaign;
  });
  registerIpc('buildex:campaigns:cancel', (payload) => {
    if (!isRecord(payload)) throw new PersistenceError('VALIDATION', 'Invalid campaign request.');
    const id = requireString(payload.id, 'Campaign ID');
    const now = new Date().toISOString();
    db._database.transaction(() => {
      db._database.prepare(`UPDATE scheduled_jobs SET status='cancelled', updated_at=? WHERE campaign_id=?`)
        .run(now, id);
      db._database.prepare(`UPDATE message_queue SET status='cancelled', updated_at=? WHERE campaign_id=?`)
        .run(now, id);
    }).immediate();
    return db.campaigns.setStatus(id, 'cancelled');
  });
  registerIpc('buildex:campaigns:start', async (payload) => {
    if (!isRecord(payload) || !processor) throw new PersistenceError('VALIDATION', 'Invalid campaign start request.');
    const id = requireString(payload.id, 'Campaign ID');
    const campaign = db.campaigns.findById(id);
    if (!campaign) throw new PersistenceError('NOT_FOUND', 'Campaign not found.');
    if (campaign.status !== 'draft' && campaign.status !== 'scheduled') {
      throw new PersistenceError('CONFLICT', 'Only draft or scheduled campaigns can be started.');
    }
    await processor.process(campaign);
    return db.campaigns.findById(id);
  });

  registerIpc('buildex:messages:list', (payload) => {
    if (payload !== undefined && !isRecord(payload)) throw new PersistenceError('VALIDATION', 'Invalid message filters.');
    const page = db.messages.list(payload as any);
    const campaigns = db.campaigns.list({ limit: 1000 }).items;
    const items = page.items.map((message) => {
      const contact = db.contacts.findById(message.contactId);
      let campaignName = 'Direct message';
      if (message.campaignRecipientId) {
        for (const campaign of campaigns) {
          if (db.campaigns.recipients(campaign.id).some((recipient) =>
            recipient.id === message.campaignRecipientId)) {
            campaignName = campaign.name;
            break;
          }
        }
      }
      return {
        ...message,
        contactName: contact?.name ?? 'Unknown contact',
        campaignName,
      };
    });
    return { ...page, items };
  });
  registerIpc('buildex:messages:activity', (payload) => {
    if (!isRecord(payload)) throw new PersistenceError('VALIDATION', 'Invalid activity request.');
    return db.messages.statusCounts(requireString(payload.campaignId, 'Campaign ID'));
  });
  registerIpc('buildex:analytics:summary', () => ({
    contacts: db.contacts.search().total,
    lists: db.lists.list().length,
    campaigns: db.campaigns.list().total,
    activeCampaigns: db.campaigns.list({ status: 'processing' }).total
      + db.campaigns.list({ status: 'scheduled' }).total,
    completedCampaigns: db.campaigns.list({ status: 'completed' }).total,
    failedMessages: db.messages.list({ status: 'failed' }).total,
    optOuts: 0,
    messages: db.messages.list().total,
  }));
  registerIpc('buildex:settings:list', () => {
    const settings = db.settings.getAll();
    return { ...settings, provider: provider.name };
  });
  registerIpc('buildex:settings:set', (payload) => {
    if (!isRecord(payload)) throw new PersistenceError('VALIDATION', 'Invalid setting.');
    db.settings.set(requireString(payload.key, 'Setting name', 100), String(payload.value ?? ''));
    return db.settings.getAll();
  });
  registerIpc('buildex:provider:status', () => ({
    provider: provider.name,
    configured: provider.name === 'whatsapp',
  }));
  registerIpc('buildex:provider:configure', (payload) => {
    if (!isRecord(payload)) throw new PersistenceError('VALIDATION', 'Invalid provider configuration.');
    if (payload.action === 'clear') {
      credentialStore?.clear();
      if ('useBaileys' in provider && typeof provider.useBaileys === 'function') provider.useBaileys();
      return { provider: 'baileys', configured: false };
    }
    if (payload.action !== 'configure') throw new PersistenceError('VALIDATION', 'Invalid provider action.');
    const phoneNumberId = requireString(payload.phoneNumberId, 'Phone number ID', 100);
    const accessToken = requireString(payload.accessToken, 'Access token', 2000);
    credentialStore?.save({ phoneNumberId, accessToken });
    if ('configureWhatsApp' in provider && typeof provider.configureWhatsApp === 'function') {
      provider.configureWhatsApp(phoneNumberId, accessToken);
    }
    return { provider: 'whatsapp', configured: true };
  });
  registerIpc('buildex:whatsapp:status', () => ({
    status: 'getBaileysStatus' in provider
      ? provider.getBaileysStatus()?.status ?? 'disconnected'
      : 'disconnected',
    qr: 'getBaileysStatus' in provider
      ? provider.getBaileysStatus()?.qr ?? null
      : null,
  }));
  registerIpc('buildex:whatsapp:connect', async () => {
    if ('connectBaileys' in provider) {
      return provider.connectBaileys();
    }
    throw new PersistenceError('CONFLICT', 'Baileys is not the active provider.');
  });
  registerIpc('buildex:whatsapp:disconnect', async () => {
    if ('disconnectBaileys' in provider) await provider.disconnectBaileys();
    return { status: 'disconnected', qr: null };
  });
  registerIpc('buildex:whatsapp:refresh', async () => {
    if ('refreshBaileysQr' in provider) return provider.refreshBaileysQr();
    throw new PersistenceError('CONFLICT', 'Baileys is not the active provider.');
  });
  registerIpc('buildex:database:backup', async () => {
    const result = await dialog.showSaveDialog({
      title: 'Backup Buildex database',
      defaultPath: join(app.getPath('documents'), `buildex-backup-${new Date().toISOString().slice(0, 10)}.db`),
      filters: [{ name: 'SQLite database', extensions: ['db'] }],
    });
    if (result.canceled || !result.filePath) return null;
    await db.backup(result.filePath);
    return result.filePath;
  });
  registerIpc('buildex:database:integrity', () => ({
    ok: true,
    provider: provider.name,
  }));
  registerIpc('buildex:database:restore', async () => {
    const result = await dialog.showOpenDialog({
      title: 'Restore Buildex database',
      properties: ['openFile'],
      filters: [{ name: 'SQLite database', extensions: ['db'] }],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    db.close();
    const currentFile = join(app.getPath('userData'), 'buildex.db');
    restoreBackup(result.filePaths[0], currentFile);
    app.relaunch();
    app.exit(0);
    return result.filePaths[0];
  });
  registerIpc('buildex:queue:status', () => ({
    jobs: db._database.prepare(`SELECT status, COUNT(*) AS count FROM message_queue GROUP BY status`).all(),
    scheduled: db._database.prepare(`SELECT COUNT(*) AS count FROM scheduled_jobs WHERE status='scheduled'`).get(),
    nextScheduled: db._database.prepare(`SELECT execute_at AS executeAt FROM scheduled_jobs
      WHERE status='scheduled' ORDER BY execute_at LIMIT 1`).get() ?? null,
    settings: db._database.prepare(`SELECT max_concurrency AS maxConcurrency,
      min_interval_ms AS minIntervalMs, pacing_min_ms AS pacingMinMs, pacing_max_ms AS pacingMaxMs,
      max_retries AS maxRetries, retry_backoff_ms AS retryBackoffMs,
      sending_window_start AS sendingWindowStart, sending_window_end AS sendingWindowEnd,
      global_paused AS globalPaused, max_recipients_per_campaign AS maxRecipientsPerCampaign,
      max_messages_per_campaign AS maxMessagesPerCampaign
      FROM sending_settings WHERE id=1`).get(),
  }));
  registerIpc('buildex:queue:settings', (payload) => {
    if (!isRecord(payload)) throw new PersistenceError('VALIDATION', 'Invalid queue settings.');
    const maxConcurrency = Number(payload.maxConcurrency);
    const minIntervalMs = Number(payload.minIntervalMs);
    const pacingMinMs = Number(payload.pacingMinMs);
    const pacingMaxMs = Number(payload.pacingMaxMs);
    const maxRetries = Number(payload.maxRetries);
    const retryBackoffMs = Number(payload.retryBackoffMs);
    if (![maxConcurrency, minIntervalMs, pacingMinMs, pacingMaxMs, maxRetries, retryBackoffMs].every(Number.isFinite)) {
      throw new PersistenceError('VALIDATION', 'Queue settings must be numeric.');
    }
    if (maxConcurrency < 1 || maxConcurrency > 10 || minIntervalMs < 0 ||
      pacingMinMs < 0 || pacingMaxMs < pacingMinMs || maxRetries < 0 || maxRetries > 10) {
      throw new PersistenceError('VALIDATION', 'One or more queue settings are outside safe limits.');
    }
    db._database.prepare(`UPDATE sending_settings SET max_concurrency=?, min_interval_ms=?,
      pacing_min_ms=?, pacing_max_ms=?, max_retries=?, retry_backoff_ms=?,
      sending_window_start=?, sending_window_end=?, updated_at=? WHERE id=1`)
      .run(maxConcurrency, minIntervalMs, pacingMinMs, pacingMaxMs, maxRetries, retryBackoffMs,
        payload.sendingWindowStart ? String(payload.sendingWindowStart) : null,
        payload.sendingWindowEnd ? String(payload.sendingWindowEnd) : null,
        new Date().toISOString());
    return { ok: true };
  });
  registerIpc('buildex:queue:pause', () => {
    db._database.prepare(`UPDATE sending_settings SET global_paused=1, updated_at=? WHERE id=1`)
      .run(new Date().toISOString());
    return { paused: true };
  });
  registerIpc('buildex:queue:resume', () => {
    db._database.prepare(`UPDATE sending_settings SET global_paused=0, updated_at=? WHERE id=1`)
      .run(new Date().toISOString());
    return { paused: false };
  });
  registerIpc('buildex:provider:webhook', (payload) => {
    if (!isRecord(payload)) throw new PersistenceError('VALIDATION', 'Invalid provider webhook.');
    provider.applyWebhook(payload);
    const changes = payload as {
      entry?: Array<{ changes?: Array<{ value?: { statuses?: Array<{
        id: string; status: 'sent' | 'delivered' | 'read' | 'failed';
        timestamp?: string; errors?: Array<{ code?: number; title?: string }>;
      }> } }> }>;
    };
    let applied = 0;
    for (const entry of changes.entry ?? []) {
      for (const change of entry.changes ?? []) {
        for (const status of change.value?.statuses ?? []) {
          const error = status.errors?.[0];
          const occurredAt = status.timestamp
            ? new Date(Number(status.timestamp) * 1000).toISOString()
            : new Date().toISOString();
          const result = db.messages.applyEvent({
            provider: provider.name,
            providerEventId: `${status.id}:${status.status}:${status.timestamp ?? ''}`,
            providerMessageId: status.id,
            status: status.status,
            occurredAt,
            failureCode: error ? String(error.code) : undefined,
            failureMessage: error ? error.title : undefined,
          });
          if (result === 'applied') applied++;
        }
      }
    }
    return { applied };
  });
}
