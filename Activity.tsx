import { useCallback, useEffect, useState } from 'react';
import { loadDemoMessages, states, type Message } from './messageData';
import { Empty, Panel } from './ui';

export default function Activity({ load = loadDemoMessages }: { load?: () => Promise<Message[]> }) {
  const [rows, setRows] = useState<Message[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [campaign, setCampaign] = useState('');
  const [state, setState] = useState('');
  const [page, setPage] = useState(0);
  const run = useCallback(() => { setFailed(false); load().then(setRows, () => setFailed(true)); }, [load]);
  useEffect(run, [run]);
  if (failed) return <div role="alert" className="panel error">Messages could not be loaded. <button onClick={run}>Try again</button></div>;
  if (!rows) return <p role="status">Loading messages…</p>;
  const found = rows.filter(m => (!campaign || m.campaign === campaign) && (!state || m.state === state));
  const pages = Math.max(1, Math.ceil(found.length / 8));
  const pick = (set: (v: string) => void) => (e: { target: { value: string } }) => { set(e.target.value); setPage(0); };
  return (
    <Panel title={window.buildex ? 'Message activity' : 'Sample messages (demo, never sent)'}>
      <div className="tools">
        <select aria-label="Campaign" value={campaign} onChange={pick(setCampaign)}><option value="">All campaigns</option>{[...new Set(rows.map(m => m.campaign))].map(c => <option key={c}>{c}</option>)}</select>
        <select aria-label="Status" value={state} onChange={pick(setState)}><option value="">All statuses</option>{states.map(s => <option key={s}>{s}</option>)}</select>
      </div>
      {found.length ? <div className="scroll"><table>
        <thead><tr><th>Contact</th><th>Campaign</th><th>Status</th><th>Date</th></tr></thead>
        <tbody>{found.slice(page * 8, page * 8 + 8).map(m => <tr key={m.id}><td>{m.contact}</td><td>{m.campaign}</td><td><span className={`state ${m.state}`}>{m.state}</span></td><td>{m.at}</td></tr>)}</tbody>
      </table></div> : <Empty title="No matching messages">Change or clear the filters.</Empty>}
      <div className="tools end"><span>Page {page + 1} of {pages}</span>
        <button disabled={!page} onClick={() => setPage(page - 1)}>Previous</button>
        <button disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</button></div>
    </Panel>);
}
