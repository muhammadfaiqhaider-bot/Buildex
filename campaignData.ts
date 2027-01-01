// PROPOSED contract + DEMO adapter. Agree states and methods with Faiq.
import type { Contact, ContactList } from './api';

export type CampaignStatus = 'draft' | 'scheduled' | 'processing' | 'completed' | 'cancelled' | 'failed';
export interface Campaign { id: string; name: string; listId: string; message: string; plannedAt: string; status: CampaignStatus }

export const templates = [
  { name: 'Seasonal offer', text: 'Hello {name}, our seasonal offer is now open. Reply STOP to opt out.' },
  { name: 'Order update', text: 'Hello {name}, there is an update on your order. Reply STOP to opt out.' },
];
export const eligible = (contacts: Contact[], list?: ContactList) =>
  contacts.filter(c => c.consent === 'granted' && list?.memberIds.includes(c.id));

export const STEPS = ['Name', 'Audience', 'Message', 'Schedule', 'Review'] as const;
export function stepError(step: number, c: Campaign, recipients: number, now = Date.now()): string {
  if (step === 0 && !c.name.trim()) return 'Enter a campaign name.';
  if (step === 1 && !recipients) return 'Choose a list with at least one consented contact.';
  if (step === 2 && !c.message.trim()) return 'Write a message.';
  if (step === 2) {
    const allowed = ['first_name', 'full_name', 'company_name', 'product_name', 'appointment_date', 'appointment_time', 'custom_field'];
    const variables = [...c.message.matchAll(/\{\{([^}]+)\}\}/g)].map(match => match[1].trim());
    const unknown = variables.find(variable => !allowed.includes(variable));
    if (unknown) return `Unknown personalization variable: {{${unknown}}}.`;
  }
  if (step === 3 && c.plannedAt && !(Date.parse(c.plannedAt) > now)) return 'Choose a time in the future.';
  return '';
}

let campaigns: Campaign[] = [];
export const demoCampaigns = {
  list: () => [...campaigns],
  save(c: Campaign) {
    const saved = { ...c, id: c.id || crypto.randomUUID() };
    campaigns = [saved, ...campaigns.filter(x => x.id !== saved.id)];
    return saved;
  },
  remove(id: string) { campaigns = campaigns.filter(c => c.id !== id); },
};

export const electronCampaigns = {
  list: async (): Promise<Campaign[]> => {
    if (!window.buildex) return [];
    const response = await window.buildex.invoke<{ items: Array<{
      id: string; name: string; status: CampaignStatus; body: string | null;
      listId: string | null; scheduledAt: string | null;
    }> }>('buildex:campaigns:list');
    if (!response.ok) throw new Error(response.error.message);
    return response.data.items.map(c => ({
      id: c.id,
      name: c.name,
      listId: c.listId || '',
      message: c.body || '',
      plannedAt: c.scheduledAt || '',
      status: c.status,
    }));
  },
  save: async (campaign: Campaign): Promise<Campaign> => {
    if (!window.buildex) throw new Error('Desktop app API is unavailable.');
    const response = await window.buildex.invoke<{
      id: string; name: string; status: CampaignStatus; body: string | null;
      listId: string | null; scheduledAt: string | null;
    }>('buildex:campaigns:save', {
      id: campaign.id || undefined,
      name: campaign.name,
      body: campaign.message,
      listId: campaign.listId || null,
    });
    if (!response.ok) throw new Error(response.error.message);
    if (campaign.plannedAt) {
      await window.buildex.invoke('buildex:campaigns:schedule', {
        id: response.data.id,
        scheduledAt: campaign.plannedAt,
      });
    }
    return {
      id: response.data.id,
      name: response.data.name,
      listId: response.data.listId || '',
      message: response.data.body || '',
      plannedAt: campaign.plannedAt,
      status: campaign.plannedAt ? 'scheduled' : 'draft',
    };
  },
  remove: async (id: string): Promise<void> => {
    if (!window.buildex) throw new Error('Desktop app API is unavailable.');
    const response = await window.buildex.invoke('buildex:campaigns:cancel', { id });
    if (!response.ok) throw new Error(response.error.message);
  },
  start: async (id: string): Promise<Campaign> => {
    if (!window.buildex) throw new Error('Desktop app API is unavailable.');
    const response = await window.buildex.invoke<{
      id: string; name: string; status: CampaignStatus; body: string | null;
      listId: string | null; scheduledAt: string | null;
    }>('buildex:campaigns:start', { id });
    if (!response.ok) throw new Error(response.error.message);
    return {
      id: response.data.id,
      name: response.data.name,
      listId: response.data.listId || '',
      message: response.data.body || '',
      plannedAt: response.data.scheduledAt || '',
      status: response.data.status,
    };
  },
};
