import { app, BrowserWindow, dialog, Menu, session } from 'electron';
import { join } from 'node:path';
import { openPersistence } from '../../../../src';
import { registerHandlers } from './ipc/handlers';
import { createMessagingProvider } from './messaging/provider';
import { CampaignProcessor } from './jobs/campaignProcessor';
import { CampaignScheduler } from './scheduler/campaignScheduler';
import { CredentialStore } from './security/credentialStore';
import { ReliableJobManager } from './jobs/reliableJobManager';

let mainWindow: BrowserWindow | null = null;
let db: ReturnType<typeof openPersistence> | null = null;
let scheduler: CampaignScheduler | null = null;
let jobManager: ReliableJobManager | null = null;

async function createWindow(): Promise<void> {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 980,
    minHeight: 640,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  if (process.env.BUILDEX_DEV_SERVER === '1') {
    await mainWindow.loadURL('http://127.0.0.1:5173');
  } else {
    await mainWindow.loadFile(join(__dirname, '../renderer/index.html'));
  }
  mainWindow.webContents.on('did-fail-load', (_event, code, description) => {
    dialog.showErrorBox('Buildex failed to load', `${description} (${code})`);
  });
  mainWindow.on('closed', () => { mainWindow = null; });
}

app.on('ready', async () => {
  Menu.setApplicationMenu(null);
  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
  session.defaultSession.setPermissionCheckHandler(() => false);

  db = openPersistence(join(app.getPath('userData'), 'buildex.db'));
  const credentialStore = new CredentialStore();
  const provider = createMessagingProvider(
    join(app.getPath('userData'), 'baileys-auth'),
    credentialStore.load() || undefined,
    (providerMessageId, status) => {
      db!.messages.applyEvent({
        provider: 'baileys',
        providerEventId: `${providerMessageId}:${status}:${Date.now()}`,
        providerMessageId,
        status,
        occurredAt: new Date().toISOString(),
      });
    },
  );
  const processor = new CampaignProcessor(db, provider);
  registerHandlers(db, provider, processor, credentialStore);
  scheduler = new CampaignScheduler(db, processor);
  scheduler.stop();
  jobManager = new ReliableJobManager(db, provider);
  jobManager.start();
  await createWindow();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) void createWindow();
});

app.on('before-quit', () => {
  scheduler?.stop();
  jobManager?.stop();
});

app.on('will-quit', () => {
  db?.close();
});
