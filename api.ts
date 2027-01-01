// PROPOSED contract + in-memory DEMO adapter. Replace with Faiq's shared types and preload API.
export type Consent = 'granted' | 'unknown' | 'opted_out';
export interface Contact { id: string; name: string; phone: string; tag: string; consent: Consent }
export type Result<T> = { ok: true; data: T } | { ok: false; error: { code: string; message: string } };
export interface Api {
  list(): Promise<Result<Contact[]>>;
  save(c: Omit<Contact, 'id'> & { id?: string }): Promise<Result<Contact>>;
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
