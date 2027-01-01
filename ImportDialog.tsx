import { useState } from 'react';
import type { Api, Contact } from './api';
import { readContacts, type ImportRow } from './csv';
import { Modal } from './ui';

export default function ImportDialog({ api, contacts, onClose, onDone }: { api: Api; contacts: Contact[]; onClose(): void; onDone(message: string): void }) {
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const valid = rows.filter(r => !r.problem);
  const skipped = rows.filter(r => r.problem);

  async function choose(file?: File) {
    setRows([]); setError('');
    if (!file) return;
    try { setRows(readContacts(await file.text(), contacts.map(c => c.phone))); }
    catch (e) { setError((e as Error).message); }
  }
  async function run() {
    setBusy(true);
    let saved = 0;
    for (const { name, phone, tag } of valid) {
      const r = await api.save({ name, phone, tag, consent: 'unknown' });
      if (r.ok) saved++;
    }
    onDone(`Imported ${saved} contacts, ${rows.length - saved} not imported (demo data).`);
  }

  return (
    <Modal title="Import contacts" onClose={onClose}>
      <label>CSV file with Name, Phone and optional Tag columns
        <input type="file" accept=".csv,text/csv" disabled={busy} onChange={e => void choose(e.target.files?.[0])} />
      </label>
      <p className="muted">Imported contacts start with no consent, whatever the file says.</p>
      <p className="error" role="alert">{error}</p>
      {rows.length > 0 && <p role="status">{valid.length} ready, {skipped.length} will be skipped.</p>}
      <ul>{skipped.slice(0, 5).map(r => <li key={r.line}>Row {r.line}: {r.problem}</li>)}</ul>
      <div className="tools end">
        <button disabled={busy} onClick={onClose}>Cancel</button>
        <button className="primary" disabled={busy || !valid.length} onClick={() => void run()}>{busy ? 'Importing…' : 'Import contacts'}</button>
      </div>
    </Modal>
  );
}
