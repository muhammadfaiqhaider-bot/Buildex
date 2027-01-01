import type { Persistence } from '../../../../../src';
import type { Campaign } from '../../../../../src/types';
import type { MessagingProvider } from '../messaging/provider';

export class CampaignProcessor {
  private running = false;

  constructor(private db: Persistence, private provider: MessagingProvider) {}

  async process(campaign: Campaign): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const summary = campaign.status === 'draft' || campaign.status === 'scheduled'
        ? this.db.campaigns.snapshotRecipients(campaign.id)
        : this.db.campaigns.recipients(campaign.id).reduce((s, r) => ({
            pending: s.pending + (r.state === 'pending' || r.state === 'queued' ? 1 : 0),
            skipped: s.skipped + (r.state === 'skipped' ? 1 : 0),
          }), { pending: 0, skipped: 0 });
      if (summary.pending === 0) {
        this.db.campaigns.setStatus(campaign.id, 'processing');
        this.db.campaigns.setStatus(campaign.id, 'completed');
        return;
      }
      this.db.campaigns.setStatus(campaign.id, 'processing');
      const recipients = this.db.campaigns.recipients(campaign.id, { state: 'pending' });
      for (let i = 0; i < recipients.length; i += 5) {
        await Promise.all(recipients.slice(i, i + 5).map((recipient) => this.processRecipient(campaign, recipient.id)));
      }
      this.db.campaigns.setStatus(campaign.id, 'completed');
    } catch (error) {
      if (campaign.status !== 'cancelled') this.db.campaigns.setStatus(campaign.id, 'failed');
      throw error;
    } finally {
      this.running = false;
    }
  }

  private async processRecipient(campaign: Campaign, recipientId: string): Promise<void> {
    const queued = this.db.messages.createQueued(recipientId, this.provider.name);
    if (!queued.ok) return;
    const allowed = this.db.messages.beginSend(queued.message.id);
    if (!allowed.ok) return;
    const result = await this.provider.send({
      recipient: allowed.message.phoneE164,
      body: campaign.body || '',
      templateName: campaign.templateName,
      templateLanguage: campaign.templateLanguage,
      idempotencyKey: allowed.message.id,
    });
    if (result.ok) {
      this.db.messages.markSubmitted(allowed.message.id, result.providerMessageId);
    } else {
      this.db.messages.markFailed(allowed.message.id, result.code, result.message);
    }
  }
}
