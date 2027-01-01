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
  const [queuePaused, setQueuePaused] = useState(false);
  const [queueNotice, setQueueNotice] = useState('');
  const [maxConcurrency, setMaxConcurrency] = useState('2');
  const [minInterval, setMinInterval] = useState('3000');
  const [pacingMin, setPacingMin] = useState('3000');
  const [pacingMax, setPacingMax] = useState('7000');
  const [maxRetries, setMaxRetries] = useState('3');
  const [retryBackoff, setRetryBackoff] = useState('30000');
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
    void window.buildex.invoke<{ settings: {
      maxConcurrency: number; minIntervalMs: number; pacingMinMs: number; pacingMaxMs: number;
      maxRetries: number; retryBackoffMs: number; globalPaused: number;
    } }>('buildex:queue:status').then(r => {
      if (!r.ok) return;
      const s = r.data.settings;
      setQueuePaused(Boolean(s.globalPaused));
      setMaxConcurrency(String(s.maxConcurrency));
      setMinInterval(String(s.minIntervalMs));
      setPacingMin(String(s.pacingMinMs));
      setPacingMax(String(s.pacingMaxMs));
      setMaxRetries(String(s.maxRetries));
      setRetryBackoff(String(s.retryBackoffMs));
    });
  }, []);
  useEffect(() => {
    if (!window.buildex) return;
    const interval = window.setInterval(() => {
      void window.buildex!.invoke<{ status: string; qr: string | null }>('buildex:whatsapp:status').then(r => {
        if (r.ok) {
          setWhatsappStatus(r.data.status);
          setQr(r.data.qr);
        }
      });
    }, 750);
    return () => window.clearInterval(interval);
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
  async function refreshQr() {
    if (!window.buildex) return;
    setProviderError('');
    const response = await window.buildex.invoke<{ status: string; qr: string | null }>('buildex:whatsapp:refresh');
    if (!response.ok) setProviderError(response.error.message);
    else { setWhatsappStatus(response.data.status); setQr(response.data.qr); }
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
  async function saveQueueSettings() {
    if (!window.buildex) return;
    setQueueNotice('');
    const response = await window.buildex.invoke('buildex:queue:settings', {
      maxConcurrency: Number(maxConcurrency),
      minIntervalMs: Number(minInterval),
      pacingMinMs: Number(pacingMin),
      pacingMaxMs: Number(pacingMax),
      maxRetries: Number(maxRetries),
      retryBackoffMs: Number(retryBackoff),
    });
    if (!response.ok) setQueueNotice(response.error.message);
    else setQueueNotice('Queue settings saved.');
  }
  async function toggleQueue() {
    if (!window.buildex) return;
    const channel = queuePaused ? 'buildex:queue:resume' : 'buildex:queue:pause';
    const response = await window.buildex.invoke<{ paused: boolean }>(channel);
    if (response.ok) { setQueuePaused(response.data.paused); setQueueNotice(response.data.paused ? 'Queue paused.' : 'Queue resumed.'); }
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
        {whatsappStatus === 'connecting' && !qr && (
          <p className="muted" role="status">Generating a new WhatsApp QR code. This can take a few seconds.</p>
        )}
        {qr && <img src={qr} alt="Scan with WhatsApp Linked Devices" style={{ width: 320, maxWidth: '100%', background: '#fff', padding: 8 }} />}
        <div className="tools">
          <button className="primary" onClick={connectWhatsApp} disabled={whatsappStatus === 'connected' || whatsappStatus === 'connecting'}>Connect with QR</button>
          <button onClick={refreshQr} disabled={whatsappStatus === 'connected'}>Refresh QR</button>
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
    <Panel title="Sending queue">
      <p className="muted">These conservative controls pace dispatch reliability. They do not guarantee account safety.</p>
      <div className="grid">
        <label>Max concurrent sends<input type="number" min="1" max="10" value={maxConcurrency} onChange={e => setMaxConcurrency(e.target.value)} /></label>
        <label>Minimum interval (ms)<input type="number" min="0" value={minInterval} onChange={e => setMinInterval(e.target.value)} /></label>
        <label>Pacing minimum (ms)<input type="number" min="0" value={pacingMin} onChange={e => setPacingMin(e.target.value)} /></label>
        <label>Pacing maximum (ms)<input type="number" min="0" value={pacingMax} onChange={e => setPacingMax(e.target.value)} /></label>
        <label>Maximum retries<input type="number" min="0" max="10" value={maxRetries} onChange={e => setMaxRetries(e.target.value)} /></label>
        <label>Retry backoff (ms)<input type="number" min="0" value={retryBackoff} onChange={e => setRetryBackoff(e.target.value)} /></label>
      </div>
      <p role="status" className={queueNotice.startsWith('Queue') ? 'muted' : 'error'}>{queueNotice}</p>
      {window.buildex && <div className="tools">
        <button className="primary" onClick={saveQueueSettings}>Save queue settings</button>
        <button onClick={toggleQueue}>{queuePaused ? 'Resume queue' : 'Pause queue'}</button>
      </div>}
    </Panel>
  </>);
}
