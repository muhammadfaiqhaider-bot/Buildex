# Zero-Budget Dependency Audit

## Retained free dependencies

| Package | Purpose | License | Cost/API/account |
|---|---|---|---|
| Electron | Desktop shell | MIT | Free |
| React / ReactDOM | Renderer UI | MIT | Free |
| TypeScript | Type safety | Apache-2.0 | Free |
| better-sqlite3 | Local SQLite persistence | MIT | Free |
| Vite | Renderer development/build | MIT | Free |
| esbuild | Main/preload bundling | MIT | Free |
| Vitest | Automated tests | MIT | Free |
| Electron Builder | Windows installer generation | MIT | Free |
| Lucide React | Free icons | ISC | Free |
| Recharts | Local charts | MIT | Free |
| qrcode | QR image generation | MIT | Free |
| @whiskeysockets/baileys | WhatsApp Web-compatible local connection | MIT | Free library; unofficial WhatsApp client |

## Messaging dependencies

The official WhatsApp Cloud API integration is optional and may produce Meta usage charges. It is not
required for core application operation.

Baileys is the zero-cost default messaging integration. It requires an internet connection and a
WhatsApp account but no API subscription. It is unofficial and WhatsApp account/action restrictions
can occur. The application does not evade limits or bans.

## Removed paid assumptions

- No paid database provider is required.
- No paid hosting is required.
- No paid analytics provider is required.
- No paid authentication provider is required.
- No cloud storage is required.
- Mock/official provider credentials are optional and not bundled with source.

## Internet-free core

Contacts, lists, consent, campaigns, local history, local analytics, settings, CSV operations,
database backup and application startup work locally. Internet is only needed for WhatsApp
authentication, connection and message transmission.
