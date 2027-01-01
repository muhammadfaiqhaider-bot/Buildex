import type { Contact } from './api';
import { loadElectronMessages } from './api';
import { demoCampaigns, electronCampaigns, type Campaign } from './campaignData';
import { demoMessages as msgs, states } from './messageData';
import { ConsentBar, Empty, Panel } from './ui';
import { useEffect, useState } from 'react';

const Bars = ({ data }: { data: [string, number][] }) => {
  const max = Math.max(1, ...data.map(d => d[1]));
  return <>{data.map(([label, n]) => <div className="chart" key={label} title={`${label}: ${n}`}><span>{label}</span><i style={{ width: `${(n / max) * 55}%` }} /><b>{n}</b></div>)}</>;
};
const count = (keys: string[]): [string, number][] => [...new Set(keys)].map(k => [k, keys.filter(x => x === k).length]);

export function Dashboard({ list, go }: { list: Contact[]; go: (p: 'Campaigns' | 'Contacts' | 'Message activity') => void }) {
  const granted = list.filter(c => c.consent === 'granted').length;
  const [campaigns, setCampaigns] = useState<Campaign[]>(demoCampaigns.list());
  const [recent, setRecent] = useState(msgs);
  const [summary, setSummary] = useState({ contacts: 0, lists: 0, campaigns: 0, activeCampaigns: 0, completedCampaigns: 0, failedMessages: 0, messages: 0 });
  useEffect(() => {
    if (!window.buildex) return;
    void electronCampaigns.list().then(setCampaigns).catch(() => setCampaigns([]));
    void loadElectronMessages().then(rows => setRecent(rows)).catch(() => setRecent([]));
    void window.buildex.invoke<typeof summary>('buildex:analytics:summary').then(r => {
      if (r.ok) setSummary(r.data);
    });
  }, []);
  const drafts = campaigns.filter(c => c.status === 'draft');
  return (<>
    <section className="hero">
      <p className="muted">Welcome back</p>
      <h2>{granted} of {list.length} contacts have consented</h2>
      <ConsentBar list={list} />
      <div className="tools"><button className="primary" onClick={() => go('Campaigns')}>Create a campaign</button><button onClick={() => go('Contacts')}>Manage contacts</button><button onClick={() => go('Message activity')}>View message activity</button></div>
    </section>
    <dl className="metrics">{[
      ['Contacts', window.buildex ? summary.contacts ?? list.length : list.length],
      ['Lists', window.buildex ? summary.lists : 0],
      ['Campaigns', window.buildex ? summary.campaigns : drafts.length],
      ['Active campaigns', window.buildex ? summary.activeCampaigns : 0],
      ['Completed campaigns', window.buildex ? summary.completedCampaigns : 0],
      ['Messages', window.buildex ? summary.messages : 0],
      ['Failed messages', window.buildex ? summary.failedMessages : 0],
    ].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    <div className="grid">
      <Panel title="Campaign drafts">{drafts.length ? drafts.slice(0, 5).map(c => <p key={c.id}>{c.name}</p>) : <Empty title="No drafts yet">Draft a campaign to see it here.</Empty>}</Panel>
      <Panel title={window.buildex ? 'Recent message activity' : 'Recent sample activity (demo)'}>{recent.slice(0, 5).map(m => <p key={m.id}>{m.contact}: <span className={`state ${m.state}`}>{m.state}</span></p>)}</Panel>
    </div>
  </>);
}

export function Analytics({ list }: { list: Contact[] }) {
  const [rows, setRows] = useState(msgs);
  useEffect(() => {
    if (!window.buildex) return;
    void loadElectronMessages().then(setRows).catch(() => setRows([]));
  }, []);
  const live = !!window.buildex;
  return (<>
    {live
      ? <p className="muted">Live data from the application database and messaging provider events.</p>
      : <p className="muted">Browser demo charts use made-up figures. No provider is connected.</p>}
    <div className="grid">
      <Panel title={live ? 'Campaign performance: read' : 'Campaign performance: read (demo)'}><Bars data={count(rows.filter(m => m.state === 'read').map(m => m.campaign))} /></Panel>
      <Panel title={live ? 'Delivery status' : 'Delivery status (demo)'}><Bars data={states.map(s => [s, rows.filter(m => m.state === s).length])} /></Panel>
      {!live && <Panel title="Contact growth (demo)"><Bars data={[['Sep', 3], ['Oct', 5], ['Nov', 8], ['Dec', 12]]} /></Panel>}
      <Panel title={live ? 'Activity over time' : 'Activity over time (demo)'}><Bars data={count(rows.map(m => m.at)).reverse()} /></Panel>
      <Panel title={live ? 'Contacts by tag' : 'Contacts by tag (demo)'}><Bars data={count(list.map(c => c.tag))} /></Panel>
    </div>
  </>);
}
