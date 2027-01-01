import type { Persistence } from '../../../../../src';
import type { CampaignProcessor } from '../jobs/campaignProcessor';

export class CampaignScheduler {
  private timer: NodeJS.Timeout | null = null;

  constructor(private db: Persistence, private processor: CampaignProcessor) {}

  start(): void {
    this.db.messages.recoverInterrupted();
    void this.tick();
    this.timer = setInterval(() => void this.tick(), 30_000);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private async tick(): Promise<void> {
    const scheduled = this.db.campaigns.list({ status: 'scheduled' }).items;
    const now = Date.now();
    for (const campaign of scheduled) {
      if (campaign.scheduledAt && Date.parse(campaign.scheduledAt) <= now) {
        await this.processor.process(campaign);
      }
    }
  }
}
