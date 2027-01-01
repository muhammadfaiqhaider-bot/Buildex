import type { Db } from '../database';
import { fail, guard } from '../errors';
import type { Message, MessageStatus, Page, ProviderEvent, SendResult } from '../types';
import { isoDate, newId, now, optional, paging, required } from '../util';
import type { ConsentRepository } from './consent';

const COLS = `m.id, m.campaign_recipient_id AS campaignRecipientId, m.contact_id AS contactId, m.phone_e164 AS phoneE164,
  m.provider, m.provider_message_id AS providerMessageId, m.status, m.failure_code AS failureCode,
  m.failure_message AS failureMessage, m.created_at AS createdAt, m.send_started_at AS sendStartedAt,
  m.submitted_at AS submittedAt, m.sent_at AS sentAt, m.delivered_at AS deliveredAt, m.read_at AS readAt,
  m.failed_at AS failedAt`;

const RANK: Record<MessageStatus, number> = { queued: 0, unknown: 1, submitted: 2, sent: 3, failed: 4, delivered: 5, read: 6 };

export class MessageRepository {
  constructor(private db: Db, private consent: ConsentRepository) {}

  findById(id: string): Message | null {
    return guard(() => (this.db.prepare(`SELECT ${COLS} FROM messages m WHERE m.id=?`).get(id) as Message) ?? null);
  }
  private get(id: string): Message {
    return this.findById(id) ?? fail('NOT_FOUND', 'Message not found.');
  }
  private recipient(recipientId: string) {
    const r = this.db.prepare(`SELECT r.contact_id AS contactId, r.phone_e164 AS phone, r.state, c.status,
      k.phone_e164 AS currentPhone FROM campaign_recipients r JOIN campaigns c ON c.id=r.campaign_id
      JOIN contacts k ON k.id=r.contact_id WHERE r.id=?`).get(recipientId) as
      { contactId: string; phone: string; state: string; status: string; currentPhone: string } | undefined;
    return r ?? fail('NOT_FOUND', 'Recipient not found.');
  }
  /** Consent is rechecked here, and a changed number is never messaged from an old snapshot. */
  private check(recipientId: string) {
    const r = this.recipient(recipientId);
    if (r.status !== 'processing') fail('CONFLICT', 'The campaign is not being processed.');
    const e = this.consent.isEligible(r.contactId);
    const reason = !e.eligible ? e.reason : r.phone !== r.currentPhone ? ('no_consent' as const) : null;
    return { r, reason };
  }
  private skip(recipientId: string, reason: string) {
    this.db.prepare(`UPDATE campaign_recipients SET state='skipped', skip_reason=? WHERE id=?`).run(reason, recipientId);
  }

  createQueued(recipientId: string, provider: string): SendResult {
    const p = required(provider, 'Provider', 100);
    return guard(() => this.db.transaction((): SendResult => {
      const { r, reason } = this.check(recipientId);
      if (r.state !== 'pending') fail('CONFLICT', 'This recipient is not waiting to be queued.');
      if (reason) { this.skip(recipientId, reason); return { ok: false, reason }; }
      const id = newId();
      this.db.prepare(`INSERT INTO messages (id,campaign_recipient_id,contact_id,phone_e164,provider,status,created_at)
        VALUES (?,?,?,?,?,'queued',?)`).run(id, recipientId, r.contactId, r.phone, p, now());
      this.db.prepare(`UPDATE campaign_recipients SET state='queued' WHERE id=?`).run(recipientId);
      return { ok: true, message: this.get(id) };
    }).immediate());
  }

  /** Call immediately before the provider call. Succeeds only once per message. */
  beginSend(messageId: string): SendResult {
    return guard(() => this.db.transaction((): SendResult => {
      const m = this.get(messageId);
      if (m.status !== 'queued' || m.sendStartedAt) fail('CONFLICT', 'This message was already handed to the sender.');
      const { reason } = this.check(m.campaignRecipientId!);
      if (reason) {
        this.db.prepare(`UPDATE messages SET status='failed', failure_code=?, failed_at=? WHERE id=?`)
          .run(reason, now(), messageId);
        this.skip(m.campaignRecipientId!, reason);
        return { ok: false, reason };
      }
      this.db.prepare('UPDATE messages SET send_started_at=? WHERE id=?').run(now(), messageId);
      return { ok: true, message: this.get(messageId) };
    }).immediate());
  }

  /** Also used to resolve an 'unknown' message the provider confirms it accepted. */
  markSubmitted(messageId: string, providerMessageId: string): Message {
    const pid = required(providerMessageId, 'Provider message ID', 500);
    return guard(() => {
      const r = this.db.prepare(`UPDATE messages SET status='submitted', provider_message_id=?, submitted_at=?
        WHERE id=? AND send_started_at IS NOT NULL AND status IN ('queued','unknown')`).run(pid, now(), messageId);
      if (!r.changes) fail('CONFLICT', 'This message cannot be marked submitted.');
      return this.get(messageId);
    });
  }
  markFailed(messageId: string, code: string, message?: string): Message {
    return guard(() => {
      const r = this.db.prepare(`UPDATE messages SET status='failed', failure_code=?, failure_message=?, failed_at=?
        WHERE id=? AND status IN ('queued','unknown','submitted')`).run(
        required(code, 'Failure code', 100), optional(message, 'Failure message'), now(), messageId);
      if (!r.changes) fail('CONFLICT', 'This message cannot be marked failed.');
      return this.get(messageId);
    });
  }
  /** Run on startup, before any sending. */
  recoverInterrupted(): number {
    return guard(() => this.db.prepare(
      `UPDATE messages SET status='unknown' WHERE status='queued' AND send_started_at IS NOT NULL`).run().changes);
  }
  findUnfinished(): Message[] {
    return guard(() => this.db.prepare(`SELECT ${COLS} FROM messages m
      WHERE m.status IN ('queued','unknown','submitted') ORDER BY m.created_at, m.id`).all() as Message[]);
  }

  /** Repeats are ignored and status never moves backwards. */
  applyEvent(e: ProviderEvent): 'applied' | 'duplicate' | 'unmatched' {
    if (!['sent', 'delivered', 'read', 'failed'].includes(e.status)) fail('VALIDATION', 'Unknown provider status.');
    const at = isoDate(e.occurredAt, 'Event time');
    const eventId = required(e.providerEventId, 'Event ID', 500);
    return guard(() => this.db.transaction(() => {
      const m = this.db.prepare(`SELECT ${COLS} FROM messages m WHERE m.provider=? AND m.provider_message_id=?`)
        .get(e.provider, e.providerMessageId) as Message | undefined;
      if (!m) return 'unmatched' as const;
      const added = this.db.prepare('INSERT INTO message_events VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING')
        .run(newId(), m.id, e.provider, eventId, e.status, at, now()).changes;
      if (!added) return 'duplicate' as const;
      const column = { sent: 'sent_at', delivered: 'delivered_at', read: 'read_at', failed: 'failed_at' }[e.status];
      this.db.prepare(`UPDATE messages SET ${column}=COALESCE(${column}, ?) WHERE id=?`).run(at, m.id);
      if (RANK[e.status] > RANK[m.status]) {
        const failed = e.status === 'failed';
        this.db.prepare('UPDATE messages SET status=?, failure_code=?, failure_message=? WHERE id=?').run(
          e.status, failed ? e.failureCode ?? 'provider' : null, failed ? e.failureMessage ?? null : null, m.id);
      }
      return 'applied' as const;
    }).immediate());
  }

  list(f: { campaignId?: string; contactId?: string; status?: MessageStatus; limit?: number; offset?: number } = {}): Page<Message> {
    const p = { campaignId: f.campaignId ?? null, contactId: f.contactId ?? null, status: f.status ?? null };
    const from = `FROM messages m LEFT JOIN campaign_recipients r ON r.id=m.campaign_recipient_id
      WHERE (@campaignId IS NULL OR r.campaign_id=@campaignId) AND (@contactId IS NULL OR m.contact_id=@contactId)
      AND (@status IS NULL OR m.status=@status)`;
    const page = paging(f);
    return guard(() => ({
      items: this.db.prepare(`SELECT ${COLS} ${from} ORDER BY m.created_at DESC, m.id LIMIT @limit OFFSET @offset`)
        .all({ ...p, ...page }) as Message[],
      total: (this.db.prepare(`SELECT COUNT(*) AS n ${from}`).get(p) as { n: number }).n,
      ...page,
    }));
  }
  statusCounts(campaignId: string): Partial<Record<MessageStatus, number>> {
    return guard(() => Object.fromEntries((this.db.prepare(`SELECT m.status, COUNT(*) AS n FROM messages m
      JOIN campaign_recipients r ON r.id=m.campaign_recipient_id WHERE r.campaign_id=? GROUP BY m.status`)
      .all(campaignId) as { status: string; n: number }[]).map((x) => [x.status, x.n])));
  }
}
