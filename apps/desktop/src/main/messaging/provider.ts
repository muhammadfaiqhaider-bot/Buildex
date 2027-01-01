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

export class MessagingProviderManager implements MessagingProvider {
  private active: MessagingProvider;
  constructor(initial: MessagingProvider) {
    this.active = initial;
  }
  get name(): string {
    return this.active.name;
  }
  configureWhatsApp(phoneNumberId: string, accessToken: string): void {
    this.active = new WhatsAppCloudProvider(phoneNumberId, accessToken);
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

export function createMessagingProvider(credentials?: { phoneNumberId: string; accessToken: string }): MessagingProviderManager {
  const phoneNumberId = credentials?.phoneNumberId || process.env.WHATSAPP_PHONE_NUMBER_ID;
  const accessToken = credentials?.accessToken || process.env.WHATSAPP_ACCESS_TOKEN;
  if (phoneNumberId && accessToken) {
    return new MessagingProviderManager(new WhatsAppCloudProvider(phoneNumberId, accessToken));
  }
  return new MessagingProviderManager(new MockMessagingProvider());
}
