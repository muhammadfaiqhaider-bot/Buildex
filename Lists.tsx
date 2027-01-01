import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { demoLists, type Contact, type ContactList, type ListsApi } from './api';
import { Badge, Empty, Modal } from './ui';

export default function Lists({ contacts, api = demoLists }: { contacts: Contact[]; api?: ListsApi }) {
  const [lists, setLists] = useState<ContactList[] | null>(null);
  const [activeId, setActiveId] = useState('');
  const [dialog, setDialog] = useState<'new' | 'rename' | 'delete' | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const active = lists?.find(l => l.id === activeId) ?? lists?.[0];

  const load = useCallback(async () => {
    const r = await api.list();
    if (r.ok) setLists(r.data); else setError(r.error.message);
  }, [api]);
  useEffect(() => { void load(); }, [load]);

  async function run(action: () => ReturnType<ListsApi['save'] | ListsApi['remove']>) {
    setBusy(true);
    const r = await action();
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    setError('');
    setDialog(null);
    if (r.data) setActiveId(r.data.id);
    await load();
  }
  const open = (kind: 'new' | 'rename' | 'delete') => { setError(''); setName(kind === 'rename' ? active!.name : ''); setDialog(kind); };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(() => api.save(dialog === 'rename' ? { ...active!, name } : { name, memberIds: [] }));
  };
  const toggle = (id: string) => void run(() => api.save({
    ...active!,
    memberIds: active!.memberIds.includes(id) ? active!.memberIds.filter(x => x !== id) : [...active!.memberIds, id],
  }));

  if (!lists) return <p role="status">{error || 'Loading…'}</p>;
  return (
    <>
      <div className="tools">
        {lists.map(l => <button key={l.id} className={l.id === active?.id ? 'primary' : ''} aria-pressed={l.id === active?.id} onClick={() => setActiveId(l.id)}>{l.name} ({l.memberIds.length})</button>)}
        <button onClick={() => open('new')}>New list</button>
      </div>
      {!dialog && <p className="error" role="alert">{error}</p>}
      <section className="panel">
        {!active ? <Empty title="No lists yet">Choose New list to group your contacts.</Empty> : (<>
          <div className="tools">
            <h2>{active.name}</h2>
            <button onClick={() => open('rename')}>Rename</button>
            <button onClick={() => open('delete')}>Delete list</button>
          </div>
          <div className="scroll"><table><tbody>{contacts.map(c => (
            <tr key={c.id}>
              <td><input type="checkbox" disabled={busy} aria-label={`${c.name} in ${active.name}`} checked={active.memberIds.includes(c.id)} onChange={() => toggle(c.id)} /></td>
              <td>{c.name}</td><td>{c.phone}</td><td><Badge value={c.consent} /></td>
            </tr>
          ))}</tbody></table></div>
        </>)}
      </section>
      {dialog && (
        <Modal title={dialog === 'new' ? 'New list' : dialog === 'rename' ? 'Rename list' : 'Delete list'} onClose={() => setDialog(null)}>
          {dialog === 'delete' ? <p>Delete “{active?.name}”? Its contacts are kept.</p> : (
            <form id="list-form" onSubmit={submit}><label>List name<input value={name} onChange={e => setName(e.target.value)} /></label></form>
          )}
          <p className="error" role="alert">{error}</p>
          <div className="tools end">
            <button onClick={() => setDialog(null)}>Cancel</button>
            {dialog === 'delete'
              ? <button className="primary" disabled={busy} onClick={() => void run(() => api.remove(active!.id))}>Delete list</button>
              : <button className="primary" disabled={busy} form="list-form">Save list</button>}
          </div>
        </Modal>
      )}
    </>
  );
}
