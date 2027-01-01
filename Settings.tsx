import { useEffect, useState } from 'react';
import { Panel } from './ui';

export default function Settings({ dark, setDark }: { dark: boolean; setDark: (v: boolean) => void }) {
  const [saved, setSaved] = useState(false);
  const [provider, setProvider] = useState('Checking…');
  const [phoneNumberId, setPhoneNumberId] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [providerError, setProviderError] = useState('');
  useEffect(() => {
    if (!window.buildex) { setProvider('Browser demo'); return; }
    void window.buildex.invoke<{ provider: string; configured: boolean }>('buildex:provider:status').then(r =>
      setProvider(r.ok
        ? r.data.configured ? 'WhatsApp Cloud API configured' : 'Mock provider (no real WhatsApp messages)'
        : 'Unavailable'));
  }, []);
  async function configureProvider() {
    setProviderError('');
    if (!window.buildex) return;
    if (!/^\d+$/.test(phoneNumberId.trim()) || accessToken.trim().length < 20) {
      setProviderError('Enter a numeric phone number ID and a valid access token.');
      return;
    }
    const response = await window.buildex.invoke<{ provider: string; configured: boolean }>('buildex:provider:configure', {
      action: 'configure',
      phoneNumberId: phoneNumberId.trim(),
      accessToken: accessToken.trim(),
    });
    if (!response.ok) setProviderError(response.error.message);
    else {
      setProvider('WhatsApp Cloud API configured');
      setAccessToken('');
    }
  }
  async function clearProvider() {
    setProviderError('');
    if (!window.buildex) return;
    const response = await window.buildex.invoke<{ provider: string; configured: boolean }>('buildex:provider:configure', { action: 'clear' });
    if (!response.ok) setProviderError(response.error.message);
    else { setProvider('Mock provider (no real WhatsApp messages)'); setPhoneNumberId(''); setAccessToken(''); }
  }
  return (<>
    <Panel title="Preferences">
      <label className="tools"><input type="checkbox" checked={dark} onChange={e => { setDark(e.target.checked); setSaved(true); }} />Dark theme</label>
      <p role="status" className="muted">{saved ? 'Theme applied.' : ''}</p>
    </Panel>
    <Panel title="Messaging provider">
      <p role="status">{provider}</p>
      {window.buildex && <>
        <label>WhatsApp phone number ID
          <input value={phoneNumberId} onChange={e => setPhoneNumberId(e.target.value)} inputMode="numeric" />
        </label>
        <label>WhatsApp access token
          <input type="password" value={accessToken} onChange={e => setAccessToken(e.target.value)} />
        </label>
        <p className="error" role="alert">{providerError}</p>
        <div className="tools">
          <button className="primary" onClick={configureProvider}>Connect WhatsApp</button>
          <button onClick={clearProvider}>Use mock provider</button>
        </div>
      </>}
    </Panel>
  </>);
}
