import { useEffect, useState } from 'react';
import { demoLists, electronLists, type Contact, type ContactList } from './api';
import { STEPS, demoCampaigns, electronCampaigns, eligible, stepError, templates, type Campaign } from './campaignData';
import { Empty, Modal, Panel } from './ui';

const blank: Campaign = { id: '', name: '', listId: '', message: '', plannedAt: '', status: 'draft' };

export default function Campaigns({ contacts, api = demoCampaigns, listApi = demoLists }: {
  contacts: Contact[];
  api?: (typeof demoCampaigns) | (typeof electronCampaigns);
  listApi?: typeof demoLists;
}) {
  const [items, setItems] = useState<Campaign[]>([]);
  const [lists, setLists] = useState<ContactList[]>([]);
  const [draft, setDraft] = useState<Campaign | null>(null);
  const [step, setStep] = useState(0);
  const [error, setError] = useState('');
  const [doomed, setDoomed] = useState<Campaign | null>(null);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    void listApi.list().then(r => { if (r.ok) setLists(r.data); });
    void Promise.resolve(api.list()).then(setItems).catch(e => setError(e.message));
  }, [api, listApi]);

  const list = lists.find(l => l.id === draft?.listId);
  const recipients = eligible(contacts, list);
  const set = (patch: Partial<Campaign>) => { setDraft({ ...draft!, ...patch }); setError(''); };
  const open = (c: Campaign) => { setDraft(c); setStep(0); setError(''); setNotice(''); };

  function next() {
    const problem = stepError(step, draft!, recipients.length);
    if (problem) return setError(problem);
    setError(''); setStep(step + 1);
  }
  async function save() {
    for (let i = 0; i < 4; i++) {
      const problem = stepError(i, draft!, recipients.length);
      if (problem) { setStep(i); return setError(problem); }
    }
    try {
      await Promise.resolve(api.save(draft!));
      setItems(await Promise.resolve(api.list()));
      setDraft(null);
      setNotice(draft!.plannedAt ? 'Campaign scheduled.' : 'Campaign saved.');
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function startNow() {
    if (!draft) return;
    for (let i = 0; i < 4; i++) {
      const problem = stepError(i, draft, recipients.length);
      if (problem) { setStep(i); setError(problem); return; }
    }
    try {
      if (!('start' in api)) {
        setError('Start processing is only available in the desktop app.');
        return;
      }
      const saved = await Promise.resolve(api.save(draft));
      const started = await api.start(saved.id);
      setItems(await Promise.resolve(api.list()));
      setDraft(null);
      setNotice(`Campaign processing finished with status: ${started.status}.`);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (!draft) return (
    <section className="panel">
      <div className="tools"><h2>Your campaigns</h2><button className="primary" onClick={() => open(blank)}>New campaign</button></div>
      <p role="status">{notice}</p>
      {!items.length ? <Empty title="No campaigns yet">Choose New campaign to write your first draft.</Empty> : (
        <div className="scroll"><table>
          <thead><tr><th>Name</th><th>Status</th><th>Planned time</th><th><span className="sr">Actions</span></th></tr></thead>
          <tbody>{items.map(c => (
            <tr key={c.id}>
              <td>{c.name}</td><td>{c.status}</td><td>{c.plannedAt ? new Date(c.plannedAt).toLocaleString() : 'Not set'}</td>
              <td><button className="link" onClick={() => open(c)}>Edit</button> <button className="link" onClick={() => setDoomed(c)}>Delete</button></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {doomed && (
        <Modal title="Delete draft" onClose={() => setDoomed(null)}>
          <p>Delete “{doomed.name}”? This cannot be undone.</p>
          <div className="tools end">
            <button onClick={() => setDoomed(null)}>Cancel</button>
            <button className="primary" onClick={() => {
              void Promise.resolve(api.remove(doomed.id)).then(async () => {
                setItems(await Promise.resolve(api.list()));
                setDoomed(null);
                setNotice('Campaign cancelled.');
              }).catch(e => setError(e.message));
            }}>Delete draft</button>
          </div>
        </Modal>
      )}
    </section>
  );

  return (
    <Panel title={draft.id ? 'Edit campaign' : 'New campaign'}>
      <ol className="steps">{STEPS.map((s, i) => <li key={s} aria-current={i === step ? 'step' : undefined}>{s}</li>)}</ol>
      {step === 0 && <label>Campaign name<input value={draft.name} onChange={e => set({ name: e.target.value })} /></label>}
      {step === 1 && (<>
        <label>Audience list
          <select value={draft.listId} onChange={e => set({ listId: e.target.value })}>
            <option value="">Choose a list</option>
            {lists.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>
        {list && <p>{recipients.length} of {list.memberIds.length} members can receive it. The rest have not consented or have opted out.</p>}
      </>)}
      {step === 2 && (<>
        <label>Start from a template (replaces the message)
          <select value="" onChange={e => set({ message: e.target.value })}>
            <option value="" disabled>Choose a template</option>
            {templates.map(t => <option key={t.name} value={t.text}>{t.name}</option>)}
          </select>
        </label>
        <label>Message<textarea rows={5} maxLength={1024} value={draft.message} onChange={e => set({ message: e.target.value })} /></label>
        <p className="muted">{draft.message.length} of 1024 characters. Demo templates are not provider approved.</p>
      </>)}
      {step === 3 && (<>
        <label>Planned send time (optional)<input type="datetime-local" value={draft.plannedAt} onChange={e => set({ plannedAt: e.target.value })} /></label>
        <p className="muted">A planned time creates a persistent scheduled campaign. It will not send immediately.</p>
      </>)}
      {step === 4 && (<>
        <p><strong>{draft.name}</strong> to {list?.name}: {recipients.length} consented recipients</p>
        <div className="bubble">{draft.message
          .replaceAll('{{first_name}}', recipients[0]?.name.split(' ')[0] ?? 'Customer')
          .replaceAll('{{full_name}}', recipients[0]?.name ?? 'Customer')
          .replaceAll('{{company_name}}', 'Your company')
          .replaceAll('{{product_name}}', 'Our product')
          .replaceAll('{{appointment_date}}', 'Your appointment date')
          .replaceAll('{{appointment_time}}', 'Your appointment time')
          .replaceAll('{{custom_field}}', 'Your message')
          .replaceAll('{name}', recipients[0]?.name ?? 'Customer')}</div>
        <p className="muted">{window.buildex ? 'Mock or configured provider status is shown in Settings.' : 'Browser demo: no real messages can be sent.'}</p>
      </>)}
      <p className="error" role="alert">{error}</p>
      <div className="tools end">
        <button onClick={() => setDraft(null)}>Discard changes</button>
        <button disabled={step === 0} onClick={() => { setStep(step - 1); setError(''); }}>Back</button>
        {step < 4
          ? <button className="primary" onClick={next}>Continue</button>
          : <>
              <button onClick={save}>Save draft</button>
              {window.buildex && 'start' in api && !draft.plannedAt && <button className="primary" onClick={startNow}>Start now</button>}
            </>}
      </div>
    </Panel>
  );
}
