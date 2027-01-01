import { rmSync } from 'node:fs';

export interface SendRequest {
  recipient: string;
  body: string;
  templateName?: string | null;
  templateLanguage?: string | null;
  idempotencyKey: string;
}

export interface ProviderSendResult {
  ok: true;
  providerMessageId: string;
  mock: boolean;
}

export type ProviderResult =
  | ProviderSendResult
  | { ok: false; code: string; message: string; retryable: boolean };

export interface MessagingProvider {
  readonly name: string;
  send(request: SendRequest): Promise<ProviderResult>;
  applyWebhook(payload: unknown): void;
}

export type WhatsAppConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'qr'
  | 'connected'
  | 'logged_out';

export class MessagingProviderManager implements MessagingProvider {
  private active: MessagingProvider;
  private readonly sessionDir: string;
  private readonly onBaileysStatus?: (providerMessageId: string, status: 'sent' | 'delivered' | 'read' | 'failed') => void;
  constructor(
    initial: MessagingProvider,
    sessionDir = '',
    onBaileysStatus?: (providerMessageId: string, status: 'sent' | 'delivered' | 'read' | 'failed') => void,
  ) {
    this.active = initial;
    this.sessionDir = sessionDir;
    this.onBaileysStatus = onBaileysStatus;
  }
  get name(): string {
    return this.active.name;
  }
  configureWhatsApp(phoneNumberId: string, accessToken: string): void {
    this.active = new WhatsAppCloudProvider(phoneNumberId, accessToken);
  }
  configureBaileys(sessionDir: string): void {
    this.active = new BaileysMessagingProvider(sessionDir, this.onBaileysStatus);
  }
  useBaileys(): void {
    this.active = new BaileysMessagingProvider(this.sessionDir, this.onBaileysStatus);
  }
  getBaileysStatus(): { status: WhatsAppConnectionStatus; qr: string | null } | null {
    return this.active instanceof BaileysMessagingProvider ? this.active.getStatus() : null;
  }
  async connectBaileys(): Promise<{ status: WhatsAppConnectionStatus; qr: string | null }> {
    if (!(this.active instanceof BaileysMessagingProvider)) return { status: 'disconnected', qr: null };
    await this.active.connect();
    return this.active.getStatus();
  }
  async disconnectBaileys(): Promise<void> {
    if (this.active instanceof BaileysMessagingProvider) await this.active.disconnect();
  }
  async refreshBaileysQr(): Promise<{ status: WhatsAppConnectionStatus; qr: string | null }> {
    if (this.active instanceof BaileysMessagingProvider) return this.active.refreshQr();
    return { status: 'disconnected', qr: null };
  }
  useMock(): void {
    this.active = new MockMessagingProvider();
  }
  send(request: SendRequest): Promise<ProviderResult> {
    return this.active.send(request);
  }
  applyWebhook(payload: unknown): void {
    this.active.applyWebhook(payload);
  }
}

export class MockMessagingProvider implements MessagingProvider {
  readonly name = 'mock';
  async send(request: SendRequest): Promise<ProviderSendResult> {
    return { ok: true, providerMessageId: `mock_${request.idempotencyKey}`, mock: true };
  }
  applyWebhook(_payload: unknown): void {}
}

export class BaileysMessagingProvider implements MessagingProvider {
    readonly name = 'baileys';
    private socket: {
      ev: {
        on(event: 'creds.update', listener: () => Promise<void>): void;
        on(event: 'connection.update', listener: (update: {
          connection?: 'open' | 'close';
          qr?: string;
          lastDisconnect?: { error?: unknown };
        }) => void): void;
        on(event: 'messages.update', listener: (updates: Array<{
          key: { id?: string | null };
          update: { status?: number };
        }>) => void): void;
        on(event: 'message-receipt.update', listener: (updates: Array<{
          key: { id?: string | null };
          receipt: {
            receiptTimestamp?: number;
            readTimestamp?: number;
            playedTimestamp?: number;
          };
        }>) => void): void;
      };
      sendMessage(jid: string, content: { text: string }): Promise<{ key?: { id?: string } }>;
      logout(): Promise<void>;
      end(error?: Error): void;
    } | null = null;
    private status: WhatsAppConnectionStatus = 'disconnected';
    private qr: string | null = null;
    private reconnectTimer: NodeJS.Timeout | null = null;
    private reconnectAttempts = 0;
    private readonly sessionDir: string;
    private readonly onStatus?: (providerMessageId: string, status: 'sent' | 'delivered' | 'read' | 'failed') => void;
    private intentionalClose = false;

    constructor(sessionDir: string, onStatus?: (providerMessageId: string, status: 'sent' | 'delivered' | 'read' | 'failed') => void) {
      this.sessionDir = sessionDir;
      this.onStatus = onStatus;
    }

    getStatus(): { status: WhatsAppConnectionStatus; qr: string | null } {
      return { status: this.status, qr: this.qr };
    }

    async connect(): Promise<void> {
      if (this.status === 'connected' || this.status === 'connecting' || this.status === 'qr') return;
      this.intentionalClose = false;
      this.status = 'connecting';
      const [{ default: makeWASocket, useMultiFileAuthState, DisconnectReason, jidNormalizedUser }, QRCode] =
        await Promise.all([
          import('@whiskeysockets/baileys'),
          import('qrcode'),
        ] as const);
      const { state, saveCreds } = await useMultiFileAuthState(this.sessionDir);
      this.socket = makeWASocket({
        auth: state,
        printQRInTerminal: false,
        browser: ['BUILDEX', 'Desktop', '1.0.0'],
      }) as typeof this.socket;
      this.socket!.ev.on('creds.update', saveCreds);
      this.socket!.ev.on('messages.update', (updates: Array<{
        key: { id?: string | null };
        update: { status?: number };
      }>) => {
        for (const item of updates) {
          if (!item.key.id) continue;
          const status = item.update.status;
          if (status === 2) this.onStatus?.(item.key.id, 'sent');
          else if (status === 3) this.onStatus?.(item.key.id, 'delivered');
          else if (status === 4 || status === 5) this.onStatus?.(item.key.id, 'read');
          else if (status === 0) this.onStatus?.(item.key.id, 'failed');
        }
      });
      this.socket!.ev.on('message-receipt.update', (updates) => {
        for (const item of updates) {
          if (!item.key.id) continue;
          if (item.receipt.readTimestamp || item.receipt.playedTimestamp) {
            this.onStatus?.(item.key.id, 'read');
          } else if (item.receipt.receiptTimestamp) {
            this.onStatus?.(item.key.id, 'delivered');
          }
        }
      });
      this.socket!.ev.on('connection.update', async (update: {
        connection?: 'open' | 'close';
        qr?: string;
        lastDisconnect?: { error?: unknown };
      }) => {
        if (update.qr) {
          this.status = 'qr';
          const qrApi = (QRCode as unknown as { default?: typeof QRCode }).default ?? QRCode;
          this.qr = await qrApi.toDataURL(update.qr, { margin: 1, width: 320 });
        }
        if (update.connection === 'open') {
          this.status = 'connected';
          this.qr = null;
          this.reconnectAttempts = 0;
        }
        if (update.connection === 'close') {
          this.status = 'disconnected';
          this.qr = null;
          if (this.intentionalClose) {
            this.intentionalClose = false;
            return;
          }
          const error = update.lastDisconnect?.error as { output?: { statusCode?: number } } | undefined;
          if (error?.output?.statusCode === DisconnectReason.loggedOut) {
            this.status = 'logged_out';
            return;
          }
          if (this.reconnectAttempts < 5) {
            this.reconnectAttempts++;
            const delay = 1000 * 2 ** (this.reconnectAttempts - 1);
            this.reconnectTimer = setTimeout(() => void this.connect(), delay);
          }
        }
      });
    }

    async disconnect(): Promise<void> {
      this.intentionalClose = true;
      if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
      if (this.socket) {
        await this.socket.logout().catch(() => this.socket?.end(new Error('Disconnected')));
        this.socket = null;
      }
      this.status = 'disconnected';
      this.qr = null;
    }

    async refreshQr(): Promise<{ status: WhatsAppConnectionStatus; qr: string | null }> {
      if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
      if (this.socket) {
        this.intentionalClose = true;
        this.socket.end(new Error('Refreshing QR code'));
        this.socket = null;
      }
      rmSync(this.sessionDir, { recursive: true, force: true });
      this.status = 'disconnected';
      this.qr = null;
      this.intentionalClose = false;
      await this.connect();
      return this.getStatus();
    }

    async send(request: SendRequest): Promise<ProviderResult> {
      if (!this.socket || this.status !== 'connected') {
        return {
          ok: false,
          code: 'not_connected',
          message: 'WhatsApp is not connected. Scan the QR code in Settings.',
          retryable: true,
        };
      }
      try {
        const [{ jidNormalizedUser }] = await Promise.all([import('@whiskeysockets/baileys')]);
        const digits = request.recipient.replace(/\D/g, '');
        const result = await this.socket.sendMessage(jidNormalizedUser(`${digits}@s.whatsapp.net`), {
          text: request.templateName
            ? `${request.templateName}\n${request.body}`
            : request.body,
        });
        if (!result.key?.id) {
          return { ok: false, code: 'no_message_id', message: 'WhatsApp did not return a message ID.', retryable: true };
        }
        return { ok: true, providerMessageId: result.key.id, mock: false };
      } catch (error) {
        return {
          ok: false,
          code: 'baileys_error',
          message: error instanceof Error ? 'WhatsApp could not send the message.' : 'WhatsApp send failed.',
          retryable: true,
        };
      }
    }

    applyWebhook(_payload: unknown): void {}
}

export class WhatsAppCloudProvider implements MessagingProvider {
  readonly name = 'whatsapp';
  constructor(private phoneNumberId: string, private accessToken: string, private maxRetries = 3) {}

  async send(request: SendRequest): Promise<ProviderResult> {
    let last: ProviderResult = { ok: false, code: 'provider_error', message: 'The provider did not respond.', retryable: true };
    for (let attempt = 0; attempt < this.maxRetries; attempt++) {
      try {
        const body = request.templateName
          ? {
              messaging_product: 'whatsapp',
              to: request.recipient.replace(/\D/g, ''),
              type: 'template',
              template: { name: request.templateName, language: { code: request.templateLanguage || 'en' } },
            }
          : {
              messaging_product: 'whatsapp',
              recipient_type: 'individual',
              to: request.recipient.replace(/\D/g, ''),
              type: 'text',
              text: { body: request.body },
            };
        const response = await fetch(`https://graph.facebook.com/v22.0/${encodeURIComponent(this.phoneNumberId)}/messages`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
        });
        const payload = await response.json() as { messages?: { id: string }[]; error?: { code?: number; message?: string } };
        if (response.ok && payload.messages?.[0]?.id) {
          return { ok: true, providerMessageId: payload.messages[0].id, mock: false };
        }
        last = {
          ok: false,
          code: String(payload.error?.code ?? response.status),
          message: payload.error?.message
            ? `WhatsApp rejected the message: ${payload.error.message}`
            : `WhatsApp rejected the message (HTTP ${response.status}).`,
          retryable: response.status === 429 || response.status >= 500,
        };
        if (!last.retryable) break;
        await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
      }
    }
    return last;
  }

  applyWebhook(_payload: unknown): void {}
}

export function createMessagingProvider(
  sessionDir: string,
  credentials?: { phoneNumberId: string; accessToken: string },
  onBaileysStatus?: (providerMessageId: string, status: 'sent' | 'delivered' | 'read' | 'failed') => void,
): MessagingProviderManager {
  const phoneNumberId = credentials?.phoneNumberId || process.env.WHATSAPP_PHONE_NUMBER_ID;
  const accessToken = credentials?.accessToken || process.env.WHATSAPP_ACCESS_TOKEN;
  if (phoneNumberId && accessToken) {
    return new MessagingProviderManager(new WhatsAppCloudProvider(phoneNumberId, accessToken), sessionDir, onBaileysStatus);
  }
  return new MessagingProviderManager(new BaileysMessagingProvider(sessionDir, onBaileysStatus), sessionDir, onBaileysStatus);
}
