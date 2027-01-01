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
  { version: 5, name: 'reliable_scheduling_queue', sql: `
CREATE TABLE scheduled_jobs (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL UNIQUE REFERENCES campaigns(id) ON DELETE CASCADE,
  execute_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled','processing','completed','cancelled','failed','expired')),
  claimed_at TEXT,
  claimed_by TEXT,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_scheduled_jobs_campaign ON scheduled_jobs(campaign_id);
CREATE INDEX idx_scheduled_jobs_due ON scheduled_jobs(status, execute_at);

CREATE TABLE message_queue (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  campaign_recipient_id TEXT NOT NULL UNIQUE REFERENCES campaign_recipients(id) ON DELETE CASCADE,
  message_id TEXT UNIQUE REFERENCES messages(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued','sending','sent','failed','cancelled','skipped','expired')),
  scheduled_at TEXT,
  dispatch_started_at TEXT,
  dispatch_completed_at TEXT,
  attempt_count INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_message_queue_recipient ON message_queue(campaign_recipient_id);
CREATE INDEX idx_message_queue_due ON message_queue(status, next_attempt_at);

CREATE TABLE message_attempts (
  id TEXT PRIMARY KEY,
  message_queue_id TEXT NOT NULL REFERENCES message_queue(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  provider_message_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('started','submitted','failed','expired')),
  error_code TEXT,
  error_message TEXT,
  started_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX idx_message_attempts_queue ON message_attempts(message_queue_id, started_at);

CREATE TABLE message_audit_logs (
  id TEXT PRIMARY KEY,
  campaign_id TEXT,
  message_queue_id TEXT,
  action TEXT NOT NULL,
  details TEXT,
  occurred_at TEXT NOT NULL
);
CREATE INDEX idx_audit_campaign ON message_audit_logs(campaign_id, occurred_at);
CREATE INDEX idx_audit_queue ON message_audit_logs(message_queue_id, occurred_at);

CREATE TABLE sending_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  max_concurrency INTEGER NOT NULL DEFAULT 2,
  min_interval_ms INTEGER NOT NULL DEFAULT 3000,
  pacing_min_ms INTEGER NOT NULL DEFAULT 3000,
  pacing_max_ms INTEGER NOT NULL DEFAULT 7000,
  max_retries INTEGER NOT NULL DEFAULT 3,
  retry_backoff_ms INTEGER NOT NULL DEFAULT 30000,
  sending_window_start TEXT,
  sending_window_end TEXT,
  global_paused INTEGER NOT NULL DEFAULT 0,
  max_recipients_per_campaign INTEGER NOT NULL DEFAULT 500,
  max_messages_per_campaign INTEGER NOT NULL DEFAULT 500,
  updated_at TEXT NOT NULL
);
INSERT INTO sending_settings (id, updated_at) VALUES (1, strftime('%Y-%m-%dT%H:%M:%fZ','now'));
` },
];
