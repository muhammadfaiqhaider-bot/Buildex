import { randomUUID } from 'node:crypto';
import type { Persistence } from '../../../../../src';
import type { MessagingProvider } from '../messaging/provider';

interface Settings {
  maxConcurrency: number;
  minIntervalMs: number;
  pacingMinMs: number;
  pacingMaxMs: number;
  maxRetries: number;
  retryBackoffMs: number;
  sendingWindowStart: string | null;
  sendingWindowEnd: string | null;
  globalPaused: number;
  maxRecipientsPerCampaign: number;
  maxMessagesPerCampaign: number;
}

function utcNow(): string {
  return new Date().toISOString();
}

function renderPersonalization(body: string, fullName: string | null): string {
  const firstName = fullName?.trim().split(/\s+/)[0] || 'Customer';
  const safeName = fullName?.trim() || 'Customer';
  return body
    .replaceAll('{{first_name}}', firstName)
    .replaceAll('{{full_name}}', safeName)
    .replaceAll('{{company_name}}', 'Your company')
    .replaceAll('{{product_name}}', 'Our product')
    .replaceAll('{{appointment_date}}', 'the appointment date')
    .replaceAll('{{appointment_time}}', 'the appointment time')
    .replaceAll('{{custom_field}}', '')
    .replace(/\{\{[^}]+\}\}/g, '');
}

export class ReliableJobManager {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private lastDispatchAt = 0;
  private stopping = false;

  constructor(private db: Persistence, private provider: MessagingProvider) {}

  start(): void {
    this.stopping = false;
    void this.recover();
    void this.tick();
    this.timer = setInterval(() => void this.tick(), 5000);
  }

  stop(): void {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private settings(): Settings {
    const row = this.db._database.prepare(`SELECT max_concurrency AS maxConcurrency,
      min_interval_ms AS minIntervalMs, pacing_min_ms AS pacingMinMs, pacing_max_ms AS pacingMaxMs,
      max_retries AS maxRetries, retry_backoff_ms AS retryBackoffMs,
      sending_window_start AS sendingWindowStart, sending_window_end AS sendingWindowEnd,
      global_paused AS globalPaused, max_recipients_per_campaign AS maxRecipientsPerCampaign,
      max_messages_per_campaign AS maxMessagesPerCampaign
      FROM sending_settings WHERE id=1`).get() as Settings;
    return row;
  }

  private recover(): void {
    this.db._database.transaction(() => {
      this.db._database.prepare(`UPDATE scheduled_jobs SET status='scheduled',
        claimed_at=NULL, claimed_by=NULL, updated_at=? WHERE status='processing'`)
        .run(utcNow());
      this.db._database.prepare(`UPDATE message_queue SET status='queued',
        dispatch_started_at=NULL, next_attempt_at=NULL, updated_at=? WHERE status='sending'`)
        .run(utcNow());
    }).immediate();
  }

  private inSendingWindow(settings: Settings): boolean {
    if (!settings.sendingWindowStart || !settings.sendingWindowEnd) return true;
    const now = new Date();
    const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    if (settings.sendingWindowStart <= settings.sendingWindowEnd) {
      return hhmm >= settings.sendingWindowStart && hhmm <= settings.sendingWindowEnd;
    }
    return hhmm >= settings.sendingWindowStart || hhmm <= settings.sendingWindowEnd;
  }

  private async tick(): Promise<void> {
    if (this.running || this.stopping) return;
    this.running = true;
    try {
      this.activateDueJobs();
      await this.dispatchQueue();
    } finally {
      this.running = false;
    }
  }

  private activateDueJobs(): void {
    const now = utcNow();
    const jobs = this.db._database.prepare(`SELECT id, campaign_id AS campaignId, execute_at AS executeAt
      FROM scheduled_jobs WHERE status='scheduled' AND execute_at<=? ORDER BY execute_at LIMIT 50`).all(now) as
      { id: string; campaignId: string; executeAt: string }[];
    for (const job of jobs) {
      this.db._database.transaction(() => {
        const claimed = this.db._database.prepare(`UPDATE scheduled_jobs
          SET status='processing', claimed_at=?, claimed_by=?, attempt_count=attempt_count+1, updated_at=?
          WHERE id=? AND status='scheduled'`).run(now, randomUUID(), now, job.id);
        if (!claimed.changes) return;
        const campaign = this.db.campaigns.findById(job.campaignId);
        if (!campaign || campaign.status === 'cancelled') {
          this.db._database.prepare(`UPDATE scheduled_jobs SET status='cancelled', updated_at=? WHERE id=?`)
            .run(now, job.id);
          return;
        }
        this.db.campaigns.snapshotRecipients(job.campaignId);
        this.db.campaigns.setStatus(job.campaignId, 'processing');
        const settings = this.settings();
        const recipients = this.db.campaigns.recipients(job.campaignId, { state: 'pending' })
          .slice(0, settings.maxRecipientsPerCampaign);
        const insert = this.db._database.prepare(`INSERT OR IGNORE INTO message_queue
          (id,campaign_id,campaign_recipient_id,message_id,status,scheduled_at,dispatch_started_at,
           dispatch_completed_at,attempt_count,next_attempt_at,idempotency_key,last_error,created_at,updated_at)
          VALUES (?,?,?,NULL,'queued',?,NULL,NULL,0,NULL,?,NULL,?,?)`);
        for (const recipient of recipients) {
          const id = randomUUID();
          insert.run(id, job.campaignId, recipient.id, now, id, now, now);
        }
        this.db._database.prepare(`UPDATE scheduled_jobs SET status='completed', updated_at=? WHERE id=?`)
          .run(now, job.id);
      }).immediate();
    }
  }

  private async dispatchQueue(): Promise<void> {
    const settings = this.settings();
    if (settings.globalPaused || !this.inSendingWindow(settings)) return;
    const now = utcNow();
    const jobs = this.db._database.prepare(`SELECT q.id, q.campaign_id AS campaignId,
      q.campaign_recipient_id AS recipientId, q.idempotency_key AS idempotencyKey,
      q.attempt_count AS attemptCount, q.message_id AS messageId
      FROM message_queue q JOIN campaigns c ON c.id=q.campaign_id
      WHERE q.status='queued' AND c.status='processing'
        AND (q.next_attempt_at IS NULL OR q.next_attempt_at<=?)
      ORDER BY q.created_at LIMIT ?`).all(now, settings.maxConcurrency) as
      { id: string; campaignId: string; recipientId: string; idempotencyKey: string; attemptCount: number; messageId: string | null }[];

    for (const job of jobs) {
      if (this.stopping) break;
      if (Date.now() - this.lastDispatchAt < settings.minIntervalMs) {
        await new Promise(resolve => setTimeout(resolve, settings.minIntervalMs));
      }
      const claimed = this.db._database.prepare(`UPDATE message_queue
        SET status='sending', dispatch_started_at=?, updated_at=?,
            attempt_count=attempt_count+1
        WHERE id=? AND status='queued'`).run(now, utcNow(), job.id);
      if (!claimed.changes) continue;
      const recipient = this.db.campaigns.recipients(job.campaignId)
        .find(r => r.id === job.recipientId);
      if (!recipient) {
        this.cancelQueueJob(job.id, 'Recipient no longer exists');
        continue;
      }
      const eligibility = this.db.consent.isEligible(recipient.contactId);
      if (!eligibility.eligible) {
        this.cancelQueueJob(job.id, `Recipient skipped: ${eligibility.reason}`);
        continue;
      }
      let queuedMessageId = job.messageId;
      let queued;
      if (queuedMessageId) {
        const existing = this.db.messages.findById(queuedMessageId);
        if (!existing) {
          this.cancelQueueJob(job.id, 'Queued message record was lost');
          continue;
        }
        queued = { ok: true as const, message: existing };
      } else {
        try {
          queued = this.db.messages.createQueued(job.recipientId, this.provider.name);
        } catch (error) {
          this.cancelQueueJob(job.id, error instanceof Error ? error.message : 'Could not queue recipient');
          continue;
        }
        if (!queued.ok) {
          this.cancelQueueJob(job.id, `Recipient skipped: ${queued.reason}`);
          continue;
        }
        queuedMessageId = queued.message.id;
        this.db._database.prepare(`UPDATE message_queue SET message_id=?, updated_at=? WHERE id=?`)
          .run(queuedMessageId, utcNow(), job.id);
      }
      const attemptId = randomUUID();
      this.db._database.prepare(`INSERT INTO message_attempts
        (id,message_queue_id,provider,status,started_at) VALUES (?,?,?,?,?)`)
        .run(attemptId, job.id, this.provider.name, 'started', utcNow());
      const allowed = this.db.messages.beginSend(queued.message.id);
      if (!allowed.ok) {
        this.cancelQueueJob(job.id, 'Recipient became ineligible');
        continue;
      }
      const campaign = this.db.campaigns.findById(job.campaignId);
      if (!campaign) {
        this.cancelQueueJob(job.id, 'Campaign no longer exists');
        continue;
      }
      const contact = this.db.contacts.findById(recipient.contactId);
      const renderedBody = renderPersonalization(campaign.body || '', contact?.name ?? null);
      if (/\{\{[^}]+\}\}/.test(renderedBody)) {
        this.cancelQueueJob(job.id, 'Message contains unresolved personalization variables');
        continue;
      }
      let result;
      try {
        result = await this.provider.send({
          recipient: allowed.message.phoneE164,
          body: renderedBody,
          templateName: campaign.templateName,
          templateLanguage: campaign.templateLanguage,
          idempotencyKey: job.idempotencyKey,
        });
      } catch (error) {
        result = {
          ok: false as const,
          code: 'send_exception',
          message: error instanceof Error ? error.message : 'The WhatsApp send threw an unexpected error.',
          retryable: true,
        };
      }
      this.lastDispatchAt = Date.now();
      if (result.ok) {
        this.db.messages.markSubmitted(allowed.message.id, result.providerMessageId);
        this.db._database.prepare(`UPDATE message_queue SET status='sent',
          message_id=?, dispatch_completed_at=?, updated_at=? WHERE id=?`)
          .run(queued.message.id, utcNow(), utcNow(), job.id);
        this.db._database.prepare(`UPDATE message_attempts SET status='submitted',
          provider_message_id=?, completed_at=? WHERE id=?`)
          .run(result.providerMessageId, utcNow(), attemptId);
      } else {
        const retryCount = job.attemptCount + 1;
        if (retryCount < settings.maxRetries && result.retryable) {
          const delay = settings.retryBackoffMs * 2 ** (retryCount - 1);
          const next = new Date(Date.now() + delay).toISOString();
          this.db._database.prepare(`UPDATE message_queue SET status='queued',
            next_attempt_at=?, last_error=?, updated_at=? WHERE id=?`)
            .run(next, result.message, utcNow(), job.id);
        } else {
          this.db.messages.markFailed(allowed.message.id, result.code, result.message);
          this.db._database.prepare(`UPDATE message_queue SET status='failed',
            message_id=?, dispatch_completed_at=?, last_error=?, updated_at=? WHERE id=?`)
            .run(queued.message.id, utcNow(), result.message, utcNow(), job.id);
        }
        this.db._database.prepare(`UPDATE message_attempts SET status='failed',
          error_code=?, error_message=?, completed_at=? WHERE id=?`)
          .run(result.code, result.message, utcNow(), attemptId);
      }

      if (settings.pacingMaxMs > settings.pacingMinMs) {
        const range = settings.pacingMaxMs - settings.pacingMinMs;
        await new Promise(resolve => setTimeout(resolve, settings.pacingMinMs + Math.floor(Math.random() * range)));
      }
    }
  }

  private cancelQueueJob(id: string, reason: string): void {
    const now = utcNow();
    this.db._database.prepare(`UPDATE message_queue SET status='skipped',
      dispatch_completed_at=?, last_error=?, updated_at=? WHERE id=?`)
      .run(now, reason, now, id);
  }

  pauseCampaign(campaignId: string, reason: string): void {
    this.db.campaigns.setStatus(campaignId, 'cancelled');
  }

  cancelScheduledJob(campaignId: string): void {
    const now = utcNow();
    this.db._database.transaction(() => {
      this.db._database.prepare(`UPDATE scheduled_jobs SET status='cancelled', updated_at=? WHERE campaign_id=?`)
        .run(now, campaignId);
      this.db._database.prepare(`UPDATE message_queue SET status='cancelled', updated_at=? WHERE campaign_id=?`)
        .run(now, campaignId);
    }).immediate();
  }
}
