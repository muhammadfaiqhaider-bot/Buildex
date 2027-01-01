// TEMPORARY: move to packages/shared once Faiq agrees the contracts.
export type Page<T> = { items: T[]; total: number; limit: number; offset: number };

export type ContactStatus = 'active' | 'archived' | 'deleted';
export interface Contact {
  id: string; name: string; phoneE164: string; email: string | null; company: string | null;
  notes: string | null; status: ContactStatus; createdAt: string; updatedAt: string; deletedAt: string | null;
}
export interface NewContact { name: string; phone: string; email?: string | null; company?: string | null; notes?: string | null }
export type ContactPatch = Partial<NewContact> & { status?: 'active' | 'archived' };
export interface ContactFilter {
  query?: string; status?: ContactStatus; listId?: string;
  sortBy?: 'name' | 'createdAt' | 'updatedAt'; direction?: 'asc' | 'desc'; limit?: number; offset?: number;
}

export interface ContactList {
  id: string; name: string; description: string | null; memberCount: number; createdAt: string; updatedAt: string;
}
export interface NewList { name: string; description?: string | null }

export type ConsentType = 'granted' | 'revoked' | 'opt_out' | 'opt_in';
export interface NewConsentEvent {
  contactId?: string; phone?: string; type: ConsentType; source: string;
  evidence?: string | null; reason?: string | null; actor?: string | null; occurredAt?: string;
}
export interface ConsentEvent {
  id: string; contactId: string | null; phoneE164: string; type: ConsentType; source: string;
  evidence: string | null; reason: string | null; actor: string | null; occurredAt: string; recordedAt: string;
}
export type IneligibleReason = 'deleted' | 'archived' | 'opted_out' | 'no_consent';
export type Eligibility = { eligible: true } | { eligible: false; reason: IneligibleReason };

export type CampaignStatus = 'draft' | 'scheduled' | 'processing' | 'completed' | 'cancelled' | 'failed';
export interface Campaign {
  id: string; name: string; status: CampaignStatus; body: string | null; templateName: string | null;
  templateLanguage: string | null; listId: string | null; scheduledAt: string | null; startedAt: string | null;
  completedAt: string | null; createdAt: string; updatedAt: string;
}
export interface NewCampaign {
  name: string; body?: string | null; templateName?: string | null; templateLanguage?: string | null; listId?: string | null;
}
export interface Recipient {
  id: string; campaignId: string; contactId: string; phoneE164: string;
  state: 'pending' | 'skipped' | 'queued'; skipReason: IneligibleReason | null; createdAt: string;
}
export interface RecipientSummary { pending: number; skipped: number }

export type MessageStatus = 'queued' | 'unknown' | 'submitted' | 'sent' | 'delivered' | 'read' | 'failed';
export interface Message {
  id: string; campaignRecipientId: string | null; contactId: string; phoneE164: string; provider: string;
  providerMessageId: string | null; status: MessageStatus; failureCode: string | null; failureMessage: string | null;
  createdAt: string; sendStartedAt: string | null; submittedAt: string | null; sentAt: string | null;
  deliveredAt: string | null; readAt: string | null; failedAt: string | null;
}
export interface ProviderEvent {
  provider: string; providerEventId: string; providerMessageId: string;
  status: 'sent' | 'delivered' | 'read' | 'failed'; occurredAt: string;
  failureCode?: string; failureMessage?: string;
}
export type SendResult = { ok: true; message: Message } | { ok: false; reason: IneligibleReason };
