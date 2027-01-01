export interface Migration { version: number; name: string; sql: string }

export const migrations: Migration[] = [
  { version: 1, name: 'core', sql: `
CREATE TABLE contacts (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, phone_e164 TEXT NOT NULL UNIQUE, email TEXT, company TEXT, notes TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived','deleted')),
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT
);
CREATE INDEX idx_contacts_name ON contacts(status, name);
CREATE TABLE contact_lists (
  id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, description TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE list_members (
  list_id TEXT NOT NULL REFERENCES contact_lists(id) ON DELETE CASCADE,
  contact_id TEXT NOT NULL REFERENCES contacts(id),
  added_at TEXT NOT NULL,
  PRIMARY KEY (list_id, contact_id)
);
CREATE INDEX idx_members_contact ON list_members(contact_id);
` },
  { version: 2, name: 'consent', sql: `
CREATE TABLE consent_events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, contact_id TEXT REFERENCES contacts(id),
  phone_e164 TEXT NOT NULL, type TEXT NOT NULL CHECK (type IN ('granted','revoked','opt_out','opt_in')),
  source TEXT NOT NULL, evidence TEXT, reason TEXT, actor TEXT, occurred_at TEXT NOT NULL, recorded_at TEXT NOT NULL
);
CREATE INDEX idx_consent_phone ON consent_events(phone_e164, occurred_at, seq);
CREATE TRIGGER consent_no_update BEFORE UPDATE ON consent_events BEGIN SELECT RAISE(ABORT, 'consent history is read only'); END;
CREATE TRIGGER consent_no_delete BEFORE DELETE ON consent_events BEGIN SELECT RAISE(ABORT, 'consent history is read only'); END;
CREATE TABLE suppressions (
  phone_e164 TEXT PRIMARY KEY, opted_out_at TEXT NOT NULL, reason TEXT,
  source_event_id TEXT NOT NULL REFERENCES consent_events(id)
);
` },
  { version: 3, name: 'campaigns', sql: `
CREATE TABLE campaigns (
  id TEXT PRIMARY KEY, name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','scheduled','processing','completed','cancelled','failed')),
  body TEXT, template_name TEXT, template_language TEXT,
  list_id TEXT REFERENCES contact_lists(id) ON DELETE SET NULL,
  scheduled_at TEXT, started_at TEXT, completed_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  CHECK (body IS NOT NULL OR template_name IS NOT NULL)
);
CREATE INDEX idx_campaigns_status ON campaigns(status, scheduled_at);
CREATE TABLE campaign_recipients (
  id TEXT PRIMARY KEY, campaign_id TEXT NOT NULL REFERENCES campaigns(id),
  contact_id TEXT NOT NULL REFERENCES contacts(id), phone_e164 TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('pending','skipped','queued')), skip_reason TEXT, created_at TEXT NOT NULL,
  UNIQUE (campaign_id, contact_id)
);
CREATE TABLE messages (
  id TEXT PRIMARY KEY, campaign_recipient_id TEXT UNIQUE REFERENCES campaign_recipients(id),
  contact_id TEXT NOT NULL REFERENCES contacts(id), phone_e164 TEXT NOT NULL, provider TEXT NOT NULL,
  provider_message_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('queued','unknown','submitted','sent','delivered','read','failed')),
  failure_code TEXT, failure_message TEXT, created_at TEXT NOT NULL, send_started_at TEXT, submitted_at TEXT,
  sent_at TEXT, delivered_at TEXT, read_at TEXT, failed_at TEXT,
  UNIQUE (provider, provider_message_id)
);
CREATE INDEX idx_messages_status ON messages(status, created_at);
CREATE INDEX idx_messages_contact ON messages(contact_id);
CREATE TABLE message_events (
  id TEXT PRIMARY KEY, message_id TEXT NOT NULL REFERENCES messages(id), provider TEXT NOT NULL,
  provider_event_id TEXT NOT NULL, status TEXT NOT NULL, occurred_at TEXT NOT NULL, received_at TEXT NOT NULL,
  UNIQUE (provider, provider_event_id)
);
CREATE INDEX idx_events_message ON message_events(message_id);
` },
  { version: 4, name: 'settings', sql: `
CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);
` },
];
