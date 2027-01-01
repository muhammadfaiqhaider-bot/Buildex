import { useState } from 'react';
import { Panel } from './ui';

export default function Settings({ dark, setDark }: { dark: boolean; setDark: (v: boolean) => void }) {
  const [saved, setSaved] = useState(false);
  return (<>
    <Panel title="Preferences">
      <label className="tools"><input type="checkbox" checked={dark} onChange={e => { setDark(e.target.checked); setSaved(true); }} />Dark theme</label>
      <p role="status" className="muted">{saved ? 'Theme applied.' : ''}</p>
    </Panel>
    <Panel title="Messaging provider"><p>Not configured. Nothing can be sent from this app yet.</p></Panel>
  </>);
}
