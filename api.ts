// PROPOSED contract + in-memory DEMO adapter. Replace with Faiq's shared types and preload API.
export type Consent = 'granted' | 'unknown' | 'opted_out';
export interface Contact { id: string; name: string; phone: string; tag: string; consent: Consent }
export type Result<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } };
export interface Api {
  list(): Promise<Result<Contact[]>>;
  save(c: Omit<Contact, 'id'> & { id?: string }): Promise<Result<Contact>>;
  remove?(id: string): Promise<Result<null>>;
}
const names = ['Ayesha Khan','Bilal Ahmed','Sana Malik','Usman Tariq','Hira Shah','Danish Ali','Maryam Iqbal','Hamza Raza','Zainab Noor','Omar Farooq','Nida Aslam','Fahad Mirza'];
let rows: Contact[] = names.map((name, i) => ({
  id: String(i + 1), name, phone: `+92 300 00000${String(i).padStart(2, '0')}`,
  tag: ['Retail', 'Wholesale', 'VIP'][i % 3],
  consent: i % 5 === 4 ? 'opted_out' : i % 4 === 3 ? 'unknown' : 'granted',
}));
export const demoApi: Api = {
  async list() { return { ok: true, data: [...rows] }; },
  async save(c) {
    if (rows.some(r => r.phone.replace(/ /g, '') === c.phone.replace(/ /g, '') && r.id !== c.id))
      return { ok: false, error: { code: 'DUPLICATE_PHONE', message: 'Another contact already uses this number.' } };
    const saved = { ...c, id: c.id ?? crypto.randomUUID() };
    rows = c.id ? rows.map(r => (r.id === c.id ? saved : r)) : [saved, ...rows];
    return { ok: true, data: saved };
  },
  async remove(id) { rows = rows.filter(r => r.id !== id); return { ok: true, data: null }; },
};

declare global {
  interface Window {
    buildex?: {
      invoke<T>(channel: import('./packages/shared/src').IpcChannel, payload?: unknown): Promise<Result<T>>;
    };
  }
}

/** Real Electron adapter. Uses demoApi only when the app is opened outside Electron. */
export const electronApi: Api = {
  async list() {
    if (!window.buildex) return { ok: false, error: { code: 'UNAVAILABLE', message: 'Desktop app API is unavailable.' } };
    const response = await window.buildex.invoke<{ items: Array<{ id: string; name: string; phoneE164: string; company: string | null }> }>('buildex:contacts:list');
    if (!response.ok) return response;
    const contacts = await Promise.all(response.data.items.map(async (row) => {
      const eligibility = await window.buildex!.invoke<{ eligible: true } | { eligible: false; reason: string }>('buildex:consent:eligibility', { contactId: row.id });
      const consent: Consent = eligibility.ok
        ? (eligibility.data.eligible ? 'granted' : eligibility.data.reason === 'opted_out' ? 'opted_out' : 'unknown')
        : 'unknown';
      return { id: row.id, name: row.name, phone: row.phoneE164, tag: row.company || 'Retail', consent };
    }));
    return { ok: true, data: contacts };
  },
  async save(contact) {
    if (!window.buildex) return { ok: false, error: { code: 'UNAVAILABLE', message: 'Desktop app API is unavailable.' } };
    const response = await window.buildex.invoke<{ id: string; name: string; phoneE164: string; company: string | null }>('buildex:contacts:save', {
      id: contact.id,
      name: contact.name,
      phone: contact.phone,
      email: null,
      company: contact.tag || null,
      notes: null,
    });
    if (!response.ok) return response;
    if (contact.consent === 'granted' || contact.consent === 'opted_out' || contact.consent === 'unknown') {
      const consent = await window.buildex.invoke('buildex:consent:record', {
        contactId: response.data.id,
        type: contact.consent === 'granted' ? 'granted' : contact.consent === 'opted_out' ? 'opt_out' : 'revoked',
        source: 'desktop',
        evidence: contact.consent === 'granted' ? 'User confirmed consent in Buildex' : null,
      });
      if (!consent.ok) return consent;
    }
    return {
      ok: true,
      data: {
        id: response.data.id,
        name: response.data.name,
        phone: response.data.phoneE164,
        tag: response.data.company || 'Retail',
        consent: contact.consent,
      },
    };
  },
  async remove(id) {
    if (!window.buildex) return { ok: false, error: { code: 'UNAVAILABLE', message: 'Desktop app API is unavailable.' } };
    return window.buildex.invoke<null>('buildex:contacts:delete', { id });
  },
};

export interface ContactList { id: string; name: string; memberIds: string[] }
let lists: ContactList[] = [{ id: 'l1', name: 'Eid offers', memberIds: ['1', '2', '3'] }];
const fail = (code: string, message: string) => ({ ok: false as const, error: { code, message } });
export const demoLists = {
  async list(): Promise<Result<ContactList[]>> { return { ok: true, data: lists.map(l => ({ ...l, memberIds: [...l.memberIds] })) }; },
  async save(input: { id?: string; name: string; memberIds: string[] }): Promise<Result<ContactList>> {
    const name = input.name.trim();
    if (!name) return fail('NAME_REQUIRED', 'Enter a list name.');
    if (lists.some(l => l.id !== input.id && l.name.toLowerCase() === name.toLowerCase()))
      return fail('DUPLICATE_NAME', 'A list with this name already exists.');
    const saved = { id: input.id ?? crypto.randomUUID(), name, memberIds: [...new Set(input.memberIds)] };
    lists = input.id ? lists.map(l => (l.id === saved.id ? saved : l)) : [...lists, saved];
    return { ok: true, data: saved };
  },
  async remove(id: string): Promise<Result<null>> { lists = lists.filter(l => l.id !== id); return { ok: true, data: null }; },
};
export type ListsApi = typeof demoLists;

export const electronLists: ListsApi = {
  async list() {
    if (!window.buildex) return { ok: false, error: { code: 'UNAVAILABLE', message: 'Desktop app API is unavailable.' } };
    const response = await window.buildex.invoke<Array<{ id: string; name: string }>>('buildex:lists:list');
    if (!response.ok) return response;
    const lists = await Promise.all(response.data.map(async (list) => {
      const members = await window.buildex!.invoke<{ items: Array<{ id: string }> }>('buildex:contacts:list', { listId: list.id });
      return { id: list.id, name: list.name, memberIds: members.ok ? members.data.items.map(c => c.id) : [] };
    }));
    return { ok: true, data: lists };
  },
  async save(input) {
    if (!window.buildex) return { ok: false, error: { code: 'UNAVAILABLE', message: 'Desktop app API is unavailable.' } };
    const response = await window.buildex.invoke<{ id: string; name: string }>('buildex:lists:save', {
      id: input.id,
      name: input.name,
    });
    if (!response.ok) return response;
    if (input.id) {
      const current = await electronLists.list();
      if (current.ok) {
        const existing = current.data.find(l => l.id === input.id);
        const existingIds = existing?.memberIds ?? [];
        const added = input.memberIds.filter(id => !existingIds.includes(id));
        const removed = existingIds.filter(id => !input.memberIds.includes(id));
        if (added.length) {
          await window.buildex.invoke('buildex:lists:members', { listId: input.id, action: 'add', contactIds: added });
        }
        if (removed.length) {
          await window.buildex.invoke('buildex:lists:members', { listId: input.id, action: 'remove', contactIds: removed });
        }
      }
    } else if (input.memberIds.length) {
      await window.buildex.invoke('buildex:lists:members', {
        listId: response.data.id,
        action: 'add',
        contactIds: input.memberIds,
      });
    }
    return { ok: true, data: { id: response.data.id, name: response.data.name, memberIds: input.memberIds } };
  },
  async remove(id) {
    if (!window.buildex) return { ok: false, error: { code: 'UNAVAILABLE', message: 'Desktop app API is unavailable.' } };
    return window.buildex.invoke<null>('buildex:lists:delete', { id });
  },
};

export async function loadElectronMessages(): Promise<Array<{
  id: string;
  contact: string;
  campaign: string;
  state: 'queued' | 'submitted' | 'sent' | 'delivered' | 'read' | 'failed';
  at: string;
}>> {
  if (!window.buildex) return [];
  const response = await window.buildex.invoke<{ items: Array<{
    id: string;
    contactId: string;
    contactName?: string;
    campaignName?: string;
    status: 'queued' | 'submitted' | 'sent' | 'delivered' | 'read' | 'failed';
    createdAt: string;
  }> }>('buildex:messages:list');
  if (!response.ok) throw new Error(response.error.message);
  return response.data.items.map(message => ({
    id: message.id,
    contact: message.contactName || message.contactId,
    campaign: message.campaignName || 'Campaign',
    state: message.status,
    at: message.createdAt,
  }));
}
