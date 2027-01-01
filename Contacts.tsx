import { useState, type FormEvent } from 'react';
import type { Api, Contact, Consent } from './api';
import { isPhone } from './csv';
import ContactDetail from './ContactDetail';
import ImportDialog from './ImportDialog';
import { Badge, Empty, Modal, consentLabel } from './ui';

const PAGE = 8;
const blank = { name: '', phone: '', tag: 'Retail', consent: 'unknown' as Consent };

export default function Contacts({ api, contacts, reload }: { api: Api; contacts: Contact[]; reload(): Promise<void> }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [asc, setAsc] = useState(true);
  const [page, setPage] = useState(0);
  const [picked, setPicked] = useState<string[]>([]);
  const [draft, setDraft] = useState<(typeof blank & { id?: string }) | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  const [viewing, setViewing] = useState<Contact | null>(null);
  const [importing, setImporting] = useState(false);

  const found = contacts
    .filter(c => (filter === 'all' || c.consent === filter) && `${c.name} ${c.phone} ${c.tag}`.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name) * (asc ? 1 : -1));
  const pages = Math.max(1, Math.ceil(found.length / PAGE));
  const current = Math.min(page, pages - 1);
  const shown = found.slice(current * PAGE, (current + 1) * PAGE);
  const toggle = (id: string) => setPicked(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id]));

  function exportCsv() {
    const cell = (v: string) => `"${(/^[=+\-@]/.test(v) ? "'" : '') + v.replace(/"/g, '""')}"`;
    const csv = [['Name', 'Phone', 'Tag', 'Consent'], ...contacts.filter(c => picked.includes(c.id)).map(c => [c.name, c.phone, c.tag, consentLabel[c.consent]])]
      .map(r => r.map(cell).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'contacts.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    if (!draft.name.trim()) return setError('Enter a name.');
    if (!isPhone(draft.phone.trim())) return setError('Start the number with + and the country code.');
    setBusy(true);
    const res = await api.save({ ...draft, name: draft.name.trim(), phone: draft.phone.trim() });
    setBusy(false);
    if (!res.ok) return setError(res.error.message);
    await reload();
    setDraft(null);
    setNotice(`Saved ${res.data.name}.`);
  }
  const edit = (c: typeof blank & { id?: string }) => { setError(''); setNotice(''); setDraft(c); };
  const field = (k: 'name' | 'phone' | 'tag', label: string) => (
    <label>{label}<input value={draft![k]} onChange={e => setDraft({ ...draft!, [k]: e.target.value })} /></label>
  );

  return (
    <section className="panel">
      <div className="tools">
        <input aria-label="Search contacts" placeholder="Search name, number or tag" value={query} onChange={e => { setQuery(e.target.value); setPage(0); }} />
        <select aria-label="Filter by consent" value={filter} onChange={e => { setFilter(e.target.value); setPage(0); }}>
          <option value="all">All consent states</option>
          {Object.entries(consentLabel).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <button onClick={exportCsv} disabled={!picked.length} title="Select contacts to export">Export selected ({picked.length})</button>
        <button onClick={() => { setNotice(''); setImporting(true); }}>Import CSV</button>
        <button className="primary" onClick={() => edit(blank)}>Add contact</button>
      </div>
      <p role="status">{notice}</p>
      {!shown.length ? <Empty title="No contacts match">Clear the search or choose another consent state.</Empty> : (
        <div className="scroll"><table>
          <thead><tr>
            <th><span className="sr">Select</span></th>
            <th aria-sort={asc ? 'ascending' : 'descending'}><button className="link" onClick={() => setAsc(!asc)}>Name {asc ? '↑' : '↓'}</button></th>
            <th>Phone</th><th>Tag</th><th>Consent</th><th><span className="sr">Actions</span></th>
          </tr></thead>
          <tbody>{shown.map(c => (
            <tr key={c.id}>
              <td><input type="checkbox" aria-label={`Select ${c.name}`} checked={picked.includes(c.id)} onChange={() => toggle(c.id)} /></td>
              <td><button className="link" onClick={() => setViewing(c)}><strong>{c.name}</strong></button></td><td>{c.phone}</td><td>{c.tag}</td><td><Badge value={c.consent} /></td>
              <td><button className="link" onClick={() => edit(c)}>Edit</button></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      <div className="tools end">
        <span>{found.length} contacts, page {current + 1} of {pages}</span>
        <button disabled={current === 0} onClick={() => setPage(current - 1)}>Previous</button>
        <button disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>Next</button>
      </div>
      {viewing && <ContactDetail contact={viewing} onClose={() => setViewing(null)} onEdit={() => { setViewing(null); edit(viewing); }} />}
      {importing && <ImportDialog api={api} contacts={contacts} onClose={() => setImporting(false)} onDone={m => { setImporting(false); setNotice(m); void reload(); }} />}
      {draft && (
        <Modal title={draft.id ? 'Edit contact' : 'Add contact'} onClose={() => setDraft(null)}>
          <form onSubmit={submit} noValidate>
            {field('name', 'Name')}{field('phone', 'Phone')}{field('tag', 'Tag')}
            <label>Consent (demo only)
              <select value={draft.consent} onChange={e => setDraft({ ...draft, consent: e.target.value as Consent })}>
                {Object.entries(consentLabel).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <p className="error" role="alert">{error}</p>
            <div className="tools end">
              <button type="button" onClick={() => setDraft(null)}>Cancel</button>
              {draft.id && <button type="button" disabled={busy} onClick={async () => {
                if (!api.remove) return setError('Deletion is unavailable.');
                setBusy(true);
                const res = await api.remove(draft.id!);
                setBusy(false);
                if (!res.ok) return setError(res.error.message);
                await reload();
                setDraft(null);
                setNotice(`Deleted ${draft.name}.`);
              }}>Delete contact</button>}
              <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save contact'}</button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  );
}
