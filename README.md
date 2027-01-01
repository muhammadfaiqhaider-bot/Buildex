# Buildex WhatsApp

Buildex WhatsApp is an Electron desktop business messaging application with React, TypeScript,
SQLite persistence, a secure typed IPC bridge, and a modular messaging provider.

## Development

```powershell
npm install
npm run dev
```

The renderer runs on Vite at `127.0.0.1:5173`. Electron opens with Node integration disabled and
context isolation enabled. The preload bridge exposes only named `buildex:*` IPC operations.

## Build and run

```powershell
npm run build
npm start
```

The production build is in `dist/renderer`, `dist/main`, and `dist/preload`.

## Tests

```powershell
npm test
npm run typecheck
```

Tests use SQLite temporary directories and the mock messaging provider. They never send real
WhatsApp messages.

## Architecture

- `src/` - MBR SQLite persistence, migrations and repositories.
- `apps/desktop/src/main/` - Electron lifecycle, IPC handlers, services, jobs and scheduler.
- `apps/desktop/src/preload/` - restricted Electron preload bridge.
- `apps/desktop/src/renderer/` - Vite/React Electron entry.
- `packages/shared/src/` - shared IPC operation names and result contracts.

All persistence access happens in the main process. The renderer must not import Node or SQLite
modules. Customer data and provider credentials are not returned as an arbitrary service API.

## Messaging providers

The zero-cost default uses Baileys, an unofficial open-source WhatsApp Web integration. Open
**Settings > Messaging provider**, select **Connect with QR**, and scan the code with WhatsApp on
your phone. Sessions are stored locally in the application data directory.

Baileys is not the official WhatsApp Business Platform. WhatsApp may change compatibility or restrict
accounts. Do not use the integration to evade limits or send unsolicited messages.

The optional official WhatsApp Cloud API remains available in Settings. To configure it through
environment variables instead:

```text
WHATSAPP_PHONE_NUMBER_ID=<your phone number ID>
WHATSAPP_ACCESS_TOKEN=<your access token>
```

Credentials must not be added to source files or SQLite settings. The provider uses the official
WhatsApp Graph API and does not use unofficial WhatsApp Web automation or browser scraping.

## Scheduling limitations

The desktop scheduler runs only while the application process is running. Scheduled campaigns do
not execute while the app or computer is offline. A relaunch recovers interrupted send records,
marks them `unknown`, and requires provider reconciliation instead of automatically resending.

## Integration

Use `window.buildex.invoke(channel, payload)` from renderer code. A complete operation list is
defined in `packages/shared/src/index.ts`. Persistence should be accessed only through MBR's
repository interfaces in `src/repositories`.
