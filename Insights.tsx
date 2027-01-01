import type { Contact } from './api';
import { demoCampaigns } from './campaignData';
import { demoMessages as msgs, states } from './messageData';
import { ConsentBar, Empty, Panel } from './ui';

const Bars = ({ data }: { data: [string, number][] }) => {
  const max = Math.max(1, ...data.map(d => d[1]));
  return <>{data.map(([label, n]) => <div className="chart" key={label} title={`${label}: ${n}`}><span>{label}</span><i style={{ width: `${(n / max) * 55}%` }} /><b>{n}</b></div>)}</>;
};
const count = (keys: string[]): [string, number][] => [...new Set(keys)].map(k => [k, keys.filter(x => x === k).length]);

export function Dashboard({ list, go }: { list: Contact[]; go: (p: 'Campaigns' | 'Contacts' | 'Message activity') => void }) {
  const granted = list.filter(c => c.consent === 'granted').length;
  const drafts = demoCampaigns.list();
  return (<>
    <section className="hero">
      <p className="muted">Welcome back</p>
      <h2>{granted} of {list.length} contacts have consented</h2>
      <ConsentBar list={list} />
      <div className="tools"><button className="primary" onClick={() => go('Campaigns')}>Draft a campaign</button><button onClick={() => go('Contacts')}>Manage contacts</button><button onClick={() => go('Message activity')}>View sample messages</button></div>
    </section>
    <dl className="metrics">{[['Contacts', list.length], ['Opted out', list.filter(c => c.consent === 'opted_out').length], ['Campaign drafts', drafts.length], ['Messages sent', 0]].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    <div className="grid">
      <Panel title="Campaign drafts">{drafts.length ? drafts.slice(0, 5).map(c => <p key={c.id}>{c.name}</p>) : <Empty title="No drafts yet">Draft a campaign to see it here.</Empty>}</Panel>
      <Panel title="Recent sample activity (demo)">{msgs.slice(0, 5).map(m => <p key={m.id}>{m.contact}: <span className={`state ${m.state}`}>{m.state}</span></p>)}</Panel>
    </div>
  </>);
}

export function Analytics({ list }: { list: Contact[] }) {
  return (<>
    <p className="muted">Charts marked demo use made-up figures. No provider is connected.</p>
    <div className="grid">
      <Panel title="Campaign performance: read (demo)"><Bars data={count(msgs.filter(m => m.state === 'read').map(m => m.campaign))} /></Panel>
      <Panel title="Delivery status (demo)"><Bars data={states.map(s => [s, msgs.filter(m => m.state === s).length])} /></Panel>
      <Panel title="Contact growth (demo)"><Bars data={[['Sep', 3], ['Oct', 5], ['Nov', 8], ['Dec', 12]]} /></Panel>
      <Panel title="Activity over time (demo)"><Bars data={count(msgs.map(m => m.at)).reverse()} /></Panel>
      <Panel title="Contacts by tag (demo contacts)"><Bars data={count(list.map(c => c.tag))} /></Panel>
    </div>
  </>);
}
