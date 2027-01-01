import { useEffect, useState } from 'react';
import { Panel } from './ui';

export default function Settings({ dark, setDark }: { dark: boolean; setDark: (v: boolean) => void }) {
  const [saved, setSaved] = useState(false);
  const [provider, setProvider] = useState('Checking…');
  useEffect(() => {
    if (!window.buildex) { setProvider('Browser demo'); return; }
    void window.buildex.invoke<{ provider: string }>('buildex:settings:list').then(r =>
      setProvider(r.ok ? r.data.provider === 'mock' ? 'Mock provider (no real WhatsApp messages)' : 'WhatsApp Cloud API' : 'Unavailable'));
  }, []);
  return (<>
    <Panel title="Preferences">
      <label className="tools"><input type="checkbox" checked={dark} onChange={e => { setDark(e.target.checked); setSaved(true); }} />Dark theme</label>
      <p role="status" className="muted">{saved ? 'Theme applied.' : ''}</p>
    </Panel>
    <Panel title="Messaging provider"><p>{provider}</p></Panel>
  </>);
}
