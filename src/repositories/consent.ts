import type { Db } from '../database';
import { fail, guard } from '../errors';
import type { ConsentEvent, Eligibility, NewConsentEvent } from '../types';
import { isoDate, newId, normalizePhone, now, optional, required } from '../util';

const COLS = `id, contact_id AS contactId, phone_e164 AS phoneE164, type, source, evidence, reason, actor,
  occurred_at AS occurredAt, recorded_at AS recordedAt`;

export class ConsentRepository {
  constructor(private db: Db) {}

  /**
   * Consent belongs to the phone number. Only 'opt_in' lifts an opt-out, and it needs evidence.
   * 'phone' without 'contactId' records e.g. a STOP reply from an unsaved number.
   */
  record(input: NewConsentEvent): ConsentEvent {
    if (!['granted', 'revoked', 'opt_out', 'opt_in'].includes(input.type)) fail('VALIDATION', 'Invalid consent type.');
    const source = required(input.source, 'Source');
    const evidence = optional(input.evidence, 'Evidence', 5000);
    if (input.type === 'opt_in' && !evidence) fail('VALIDATION', 'Evidence is required to opt a number back in.');
    const recordedAt = now();
    const occurredAt = input.occurredAt ? isoDate(input.occurredAt, 'Date') : recordedAt;
    if (occurredAt > recordedAt) fail('VALIDATION', 'The consent date cannot be in the future.');

    return guard(() => this.db.transaction(() => {
      let phone = input.phone ? normalizePhone(input.phone) : null;
      let contactId: string | null = null;
      if (input.contactId) {
        const c = this.db.prepare('SELECT id, phone_e164 AS p FROM contacts WHERE id=?').get(input.contactId) as
          { id: string; p: string } | undefined;
        if (!c) return fail('NOT_FOUND', 'Contact not found.');
        if (phone && phone !== c.p) fail('VALIDATION', 'The phone number does not belong to this contact.');
        phone = c.p;
        contactId = c.id;
      }
      if (!phone) return fail('VALIDATION', 'A contact or phone number is required.');
      const ev: ConsentEvent = {
        id: newId(), contactId, phoneE164: phone, type: input.type, source, evidence,
        reason: optional(input.reason, 'Reason'), actor: optional(input.actor, 'Actor', 200), occurredAt, recordedAt,
      };
      const sup = this.db.prepare('SELECT opted_out_at AS at FROM suppressions WHERE phone_e164=?').get(phone) as
        { at: string } | undefined;
      if (ev.type === 'opt_in' && sup && occurredAt < sup.at)
        fail('CONFLICT', 'This opt-in is older than the latest opt-out.');
      this.db.prepare(`INSERT INTO consent_events
        (id,contact_id,phone_e164,type,source,evidence,reason,actor,occurred_at,recorded_at)
        VALUES (@id,@contactId,@phoneE164,@type,@source,@evidence,@reason,@actor,@occurredAt,@recordedAt)`).run(ev);
      if (ev.type === 'opt_out') {
        this.db.prepare(`INSERT INTO suppressions VALUES (?,?,?,?) ON CONFLICT(phone_e164) DO UPDATE SET
          opted_out_at=max(opted_out_at, excluded.opted_out_at)`).run(phone, occurredAt, ev.reason, ev.id);
      } else if (ev.type === 'opt_in') {
        this.db.prepare('DELETE FROM suppressions WHERE phone_e164=?').run(phone);
      }
      return ev;
    }).immediate());
  }

  recordOptOut(input: Omit<NewConsentEvent, 'type'>): ConsentEvent {
    return this.record({ ...input, type: 'opt_out' });
  }

  history(contactId: string): ConsentEvent[] {
    return guard(() => this.db.prepare(`SELECT ${COLS} FROM consent_events WHERE contact_id=@contactId
      OR phone_e164=(SELECT phone_e164 FROM contacts WHERE id=@contactId) ORDER BY occurred_at, seq`)
      .all({ contactId }) as ConsentEvent[]);
  }

  isEligible(contactId: string): Eligibility {
    return guard((): Eligibility => {
      const r = this.db.prepare(`SELECT c.status,
        EXISTS (SELECT 1 FROM suppressions s WHERE s.phone_e164=c.phone_e164) AS suppressed,
        (SELECT type FROM consent_events e WHERE e.phone_e164=c.phone_e164
          ORDER BY occurred_at DESC, seq DESC LIMIT 1) AS latest
        FROM contacts c WHERE c.id=?`).get(contactId) as
        { status: string; suppressed: number; latest: string | null } | undefined;
      if (!r) return fail('NOT_FOUND', 'Contact not found.');
      if (r.status === 'deleted' || r.status === 'archived') return { eligible: false, reason: r.status };
      if (r.suppressed) return { eligible: false, reason: 'opted_out' };
      if (r.latest !== 'granted' && r.latest !== 'opt_in') return { eligible: false, reason: 'no_consent' };
      return { eligible: true };
    });
  }
}
