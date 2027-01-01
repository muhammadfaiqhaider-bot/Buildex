import type { Db } from '../database';
import { fail, guard } from '../errors';
import type { Campaign, CampaignStatus, NewCampaign, Page, Recipient, RecipientSummary } from '../types';
import { isoDate, newId, now, optional, paging, required } from '../util';
import type { ConsentRepository } from './consent';

const COLS = `id, name, status, body, template_name AS templateName, template_language AS templateLanguage,
  list_id AS listId, scheduled_at AS scheduledAt, started_at AS startedAt, completed_at AS completedAt,
  created_at AS createdAt, updated_at AS updatedAt`;

const NEXT: Record<CampaignStatus, CampaignStatus[]> = {
  draft: ['scheduled', 'processing', 'cancelled'],
  scheduled: ['draft', 'processing', 'cancelled'],
  processing: ['completed', 'failed', 'cancelled'],
  completed: [], cancelled: [], failed: [],
};

function content(c: NewCampaign) {
  const body = optional(c.body, 'Message', 4096), templateName = optional(c.templateName, 'Template', 512);
  if (!body && !templateName) fail('VALIDATION', 'A message or template is required.');
  return { name: required(c.name, 'Campaign name'), body, templateName,
    templateLanguage: optional(c.templateLanguage, 'Language', 20), listId: c.listId || null };
}

export class CampaignRepository {
  constructor(private db: Db, private consent: ConsentRepository) {}

  findById(id: string): Campaign | null {
    return guard(() => (this.db.prepare(`SELECT ${COLS} FROM campaigns WHERE id=?`).get(id) as Campaign) ?? null);
  }
  private get(id: string): Campaign {
    return this.findById(id) ?? fail('NOT_FOUND', 'Campaign not found.');
  }
  list(f: { status?: CampaignStatus; limit?: number; offset?: number } = {}): Page<Campaign> {
    const page = paging(f), w = f.status ? 'WHERE status=@status' : '', p = f.status ? { status: f.status } : {};
    return guard(() => ({
      items: this.db.prepare(`SELECT ${COLS} FROM campaigns ${w} ORDER BY created_at DESC, id LIMIT @limit OFFSET @offset`)
        .all({ ...p, ...page }) as Campaign[],
      total: (this.db.prepare(`SELECT COUNT(*) AS n FROM campaigns ${w}`).get(p) as { n: number }).n,
      ...page,
    }));
  }
  create(input: NewCampaign): Campaign {
    const row = { ...content(input), id: newId(), at: now() };
    return guard(() => {
      this.db.prepare(`INSERT INTO campaigns (id,name,body,template_name,template_language,list_id,created_at,updated_at)
        VALUES (@id,@name,@body,@templateName,@templateLanguage,@listId,@at,@at)`).run(row);
      return this.get(row.id);
    });
  }
  /** Drafts only. Changing the list discards the recipient snapshot. */
  update(id: string, patch: Partial<NewCampaign>): Campaign {
    return guard(() => this.db.transaction(() => {
      const c = this.get(id);
      if (c.status !== 'draft') fail('CONFLICT', 'Only draft campaigns can be edited.');
      const row = { ...content({ ...c, ...patch }), id, at: now() };
      if (row.listId !== c.listId) this.db.prepare('DELETE FROM campaign_recipients WHERE campaign_id=?').run(id);
      this.db.prepare(`UPDATE campaigns SET name=@name, body=@body, template_name=@templateName,
        template_language=@templateLanguage, list_id=@listId, updated_at=@at WHERE id=@id`).run(row);
      return this.get(id);
    }).immediate());
  }
  setStatus(id: string, status: CampaignStatus, scheduledAt?: string): Campaign {
    return guard(() => this.db.transaction(() => {
      const c = this.get(id);
      if (!NEXT[c.status].includes(status)) fail('CONFLICT', `A ${c.status} campaign cannot become ${status}.`);
      if (status === 'scheduled' && !scheduledAt) fail('VALIDATION', 'A schedule time is required.');
      const at = now();
      this.db.prepare(`UPDATE campaigns SET status=@status, updated_at=@at, scheduled_at=@scheduled,
        started_at=@started, completed_at=@completed WHERE id=@id`).run({
        id, status, at,
        scheduled: status === 'scheduled' ? isoDate(scheduledAt!, 'Schedule time') : status === 'draft' ? null : c.scheduledAt,
        started: status === 'processing' ? at : c.startedAt,
        completed: ['completed', 'failed', 'cancelled'].includes(status) ? at : null,
      });
      return this.get(id);
    }).immediate());
  }
  /** Records who the campaign targets and why anyone is skipped. */
  snapshotRecipients(campaignId: string): RecipientSummary {
    return guard(() => this.db.transaction(() => {
      const c = this.get(campaignId);
      if (c.status !== 'draft' && c.status !== 'scheduled') fail('CONFLICT', 'The audience is already fixed.');
      if (!c.listId) fail('VALIDATION', 'Choose a list first.');
      this.db.prepare('DELETE FROM campaign_recipients WHERE campaign_id=?').run(campaignId);
      const members = this.db.prepare(`SELECT c.id, c.phone_e164 AS phone FROM list_members m
        JOIN contacts c ON c.id=m.contact_id WHERE m.list_id=?`).all(c.listId) as { id: string; phone: string }[];
      const insert = this.db.prepare('INSERT INTO campaign_recipients VALUES (?,?,?,?,?,?,?)');
      const summary = { pending: 0, skipped: 0 };
      for (const m of members) {
        const e = this.consent.isEligible(m.id);
        const state = e.eligible ? 'pending' : 'skipped';
        summary[state]++;
        insert.run(newId(), campaignId, m.id, m.phone, state, e.eligible ? null : e.reason, now());
      }
      return summary;
    }).immediate());
  }
  recipients(campaignId: string, f: { state?: Recipient['state']; limit?: number; offset?: number } = {}): Recipient[] {
    return guard(() => this.db.prepare(`SELECT id, campaign_id AS campaignId, contact_id AS contactId,
      phone_e164 AS phoneE164, state, skip_reason AS skipReason, created_at AS createdAt FROM campaign_recipients
      WHERE campaign_id=@campaignId AND (@state IS NULL OR state=@state) ORDER BY created_at, id LIMIT @limit OFFSET @offset`)
      .all({ campaignId, state: f.state ?? null, ...paging(f) }) as Recipient[]);
  }
}
