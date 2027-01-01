import { useEffect, useState } from 'react';
import { Panel } from './ui';

export default function Settings({ dark, setDark }: { dark: boolean; setDark: (v: boolean) => void }) {
  const [saved, setSaved] = useState(false);
  const [provider, setProvider] = useState('Checking…');
  const [phoneNumberId, setPhoneNumberId] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [providerError, setProviderError] = useState('');
  const [whatsappStatus, setWhatsappStatus] = useState('disconnected');
  const [qr, setQr] = useState<string | null>(null);
  const [databaseNotice, setDatabaseNotice] = useState('');
  useEffect(() => {
    if (!window.buildex) { setProvider('Browser demo'); return; }
    void window.buildex.invoke<{ provider: string; configured: boolean }>('buildex:provider:status').then(r =>
      setProvider(r.ok
        ? r.data.provider === 'baileys'
          ? 'Baileys WhatsApp Web connection'
          : r.data.configured ? 'WhatsApp Cloud API configured' : 'Mock provider'
        : 'Unavailable'));
    void window.buildex.invoke<{ status: string; qr: string | null }>('buildex:whatsapp:status').then(r => {
      if (r.ok) { setWhatsappStatus(r.data.status); setQr(r.data.qr); }
    });
  }, []);
  async function refreshWhatsApp() {
    if (!window.buildex) return;
    const response = await window.buildex.invoke<{ status: string; qr: string | null }>('buildex:whatsapp:status');
    if (response.ok) { setWhatsappStatus(response.data.status); setQr(response.data.qr); }
  }
  async function connectWhatsApp() {
    if (!window.buildex) return;
    setProviderError('');
    const response = await window.buildex.invoke<{ status: string; qr: string | null }>('buildex:whatsapp:connect');
    if (!response.ok) setProviderError(response.error.message);
    else { setWhatsappStatus(response.data.status); setQr(response.data.qr); }
  }
  async function disconnectWhatsApp() {
    if (!window.buildex) return;
    setProviderError('');
    const response = await window.buildex.invoke<{ status: string; qr: string | null }>('buildex:whatsapp:disconnect');
    if (!response.ok) setProviderError(response.error.message);
    else { setWhatsappStatus(response.data.status); setQr(null); }
  }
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
  async function backupDatabase() {
    if (!window.buildex) return;
    setDatabaseNotice('');
    const response = await window.buildex.invoke<string | null>('buildex:database:backup');
    if (!response.ok) setDatabaseNotice(response.error.message);
    else setDatabaseNotice(response.data ? `Backup created: ${response.data}` : 'Backup cancelled.');
  }
  async function restoreDatabase() {
    if (!window.buildex) return;
    if (!window.confirm('Restore a database backup? The current database will be backed up automatically before restoration.')) return;
    setDatabaseNotice('');
    const response = await window.buildex.invoke<string | null>('buildex:database:restore');
    if (!response.ok) setDatabaseNotice(response.error.message);
    else setDatabaseNotice(response.data ? 'Restoring database and restarting...' : 'Restore cancelled.');
  }
  return (<>
    <Panel title="Preferences">
      <label className="tools"><input type="checkbox" checked={dark} onChange={e => { setDark(e.target.checked); setSaved(true); }} />Dark theme</label>
      <p role="status" className="muted">{saved ? 'Theme applied.' : ''}</p>
    </Panel>
    <Panel title="Messaging provider">
      <p role="status">{provider}</p>
      {window.buildex && <>
        <h3>Free WhatsApp Web connection (Baileys)</h3>
        <p className="muted">Unofficial integration. WhatsApp account restrictions may apply. No monthly API fee.</p>
        <p><strong>Status:</strong> {whatsappStatus}</p>
        {qr && <img src={qr} alt="Scan with WhatsApp Linked Devices" style={{ width: 320, maxWidth: '100%', background: '#fff', padding: 8 }} />}
        <div className="tools">
          <button className="primary" onClick={connectWhatsApp} disabled={whatsappStatus === 'connected' || whatsappStatus === 'connecting'}>Connect with QR</button>
          <button onClick={disconnectWhatsApp} disabled={whatsappStatus === 'disconnected'}>Disconnect</button>
          <button onClick={refreshWhatsApp}>Refresh status</button>
        </div>
      </>}
      <hr />
      <h3>Optional official WhatsApp Cloud API</h3>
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
    <Panel title="Database management">
      <p>Database and optional session data are stored locally on this Windows computer.</p>
      <p role="status" className="muted">{databaseNotice}</p>
      {window.buildex && <div className="tools">
        <button className="primary" onClick={backupDatabase}>Create database backup</button>
        <button onClick={restoreDatabase}>Restore database backup</button>
      </div>}
    </Panel>
  </>);
}
