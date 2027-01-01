import { useCallback, useEffect, useState } from 'react';
import { demoApi, electronApi, electronLists, loadElectronMessages, type Api, type Contact } from './api';
import { electronCampaigns } from './campaignData';
import Activity from './Activity';
import Settings from './Settings';
import { Analytics, Dashboard } from './Insights';
import Contacts from './Contacts';
import Lists from './Lists';
import Campaigns from './Campaigns';
import './styles.css';

const pages = ['Dashboard', 'Contacts', 'Lists and groups', 'Campaigns', 'Message activity', 'Analytics', 'Settings'] as const;
type Page = (typeof pages)[number];

export default function App({ api = (window.buildex ? electronApi : demoApi) }: { api?: Api }) {
  const [page, setPage] = useState<Page>('Dashboard');
  const [dark, setDark] = useState(() => {
    try { const t = localStorage.getItem('theme'); if (t) return t === 'dark'; } catch { /* storage unavailable */ }
    return matchMedia('(prefers-color-scheme: dark)').matches;
  });
  const [contacts, setContacts] = useState<Contact[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      const r = await api.list();
      if (r.ok) { setContacts(r.data); setError(''); } else setError(r.error.message);
    } catch { setError('Could not reach the app service.'); }
  }, [api]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    try { localStorage.setItem('theme', dark ? 'dark' : 'light'); } catch { /* not remembered */ } }, [dark]);

  function body(list: Contact[]) {
    switch (page) {
      case 'Dashboard': return <Dashboard list={list} go={setPage} />;
      case 'Contacts': return <Contacts api={api} contacts={list} reload={load} />;
      case 'Campaigns': return <Campaigns
        contacts={list}
        api={window.buildex ? electronCampaigns : undefined}
        listApi={window.buildex ? electronLists : undefined}
      />;
      case 'Analytics': return <Analytics list={list} />;
      case 'Settings': return <Settings dark={dark} setDark={setDark} />;
      case 'Lists and groups': return <Lists contacts={list} api={window.buildex ? electronLists : undefined} />;
      case 'Message activity': return <Activity load={window.buildex ? loadElectronMessages : undefined} />;
    }
  }

  return (
    <div className="app">
      <nav aria-label="Main">
        <div className="brand">Buildex WhatsApp</div>
        {pages.map(p => <button key={p} aria-current={p === page ? 'page' : undefined} onClick={() => setPage(p)}>{p}</button>)}
      </nav>
      <main>
        <header>
          <h1>{page}</h1>
          {!window.buildex && <span className="demo">Browser demo</span>}
          <button onClick={() => setDark(!dark)}>{dark ? 'Light theme' : 'Dark theme'}</button>
        </header>
        {error ? <div role="alert" className="panel error">{error} <button onClick={load}>Try again</button></div>
          : contacts ? body(contacts) : <p role="status">Loading…</p>}
      </main>
    </div>
  );
}
