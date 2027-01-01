import type { Db } from '../database';
import { fail, guard } from '../errors';
import type { Contact, ContactFilter, ContactPatch, NewContact, Page } from '../types';
import { newId, normalizePhone, now, optional, paging, required } from '../util';

const COLS = `c.id, c.name, c.phone_e164 AS phoneE164, c.email, c.company, c.notes, c.status,
  c.created_at AS createdAt, c.updated_at AS updatedAt, c.deleted_at AS deletedAt`;

function email(v: string | null | undefined) {
  const e = optional(v, 'Email', 254);
  if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) fail('VALIDATION', 'Enter a valid email address.');
  return e;
}

export class ContactRepository {
  constructor(private db: Db) {}

  findById(id: string): Contact | null {
    return guard(() => (this.db.prepare(`SELECT ${COLS} FROM contacts c WHERE c.id = ?`).get(id) as Contact) ?? null);
  }

  findByPhone(phone: string): Contact | null {
    const p = normalizePhone(phone);
    return guard(() => (this.db.prepare(`SELECT ${COLS} FROM contacts c WHERE c.phone_e164 = ?`).get(p) as Contact) ?? null);
  }

  /** A previously deleted number is restored. Its consent history is not touched. */
  create(input: NewContact): Contact {
    const row = {
      name: required(input.name, 'Name'), phone: normalizePhone(input.phone), email: email(input.email),
      company: optional(input.company, 'Company', 200), notes: optional(input.notes, 'Notes', 5000), at: now(),
    };
    return guard(() => this.db.transaction(() => {
      const existing = this.findByPhone(row.phone);
      if (existing && existing.status !== 'deleted') fail('DUPLICATE', 'A contact with this phone number already exists.');
      const id = existing?.id ?? newId();
      if (existing) {
        this.db.prepare(`UPDATE contacts SET name=@name, email=@email, company=@company, notes=@notes,
          status='active', deleted_at=NULL, updated_at=@at WHERE id=@id`).run({ ...row, id });
      } else {
        this.db.prepare(`INSERT INTO contacts (id,name,phone_e164,email,company,notes,created_at,updated_at)
          VALUES (@id,@name,@phone,@email,@company,@notes,@at,@at)`).run({ ...row, id });
      }
      return this.findById(id)!;
    }).immediate());
  }

  update(id: string, patch: ContactPatch): Contact {
    return guard(() => this.db.transaction(() => {
      const c = this.findById(id);
      if (!c || c.status === 'deleted') return fail('NOT_FOUND', 'Contact not found.');
      if (patch.status && !['active', 'archived'].includes(patch.status)) fail('VALIDATION', 'Invalid status.');
      this.db.prepare(`UPDATE contacts SET name=@name, phone_e164=@phone, email=@email, company=@company,
        notes=@notes, status=@status, updated_at=@at WHERE id=@id`).run({
        id, at: now(), status: patch.status ?? c.status,
        name: patch.name === undefined ? c.name : required(patch.name, 'Name'),
        phone: patch.phone === undefined ? c.phoneE164 : normalizePhone(patch.phone),
        email: patch.email === undefined ? c.email : email(patch.email),
        company: patch.company === undefined ? c.company : optional(patch.company, 'Company', 200),
        notes: patch.notes === undefined ? c.notes : optional(patch.notes, 'Notes', 5000),
      });
      return this.findById(id)!;
    }).immediate());
  }

  markDeleted(id: string): void {
    guard(() => this.db.transaction(() => {
      const at = now();
      const r = this.db.prepare(`UPDATE contacts SET status='deleted', deleted_at=?, updated_at=?
        WHERE id=? AND status<>'deleted'`).run(at, at, id);
      if (!r.changes) fail('NOT_FOUND', 'Contact not found.');
      this.db.prepare('DELETE FROM list_members WHERE contact_id=?').run(id);
    }).immediate());
  }

  /** Deleted contacts are hidden unless status:'deleted' is asked for. */
  search(filter: ContactFilter = {}): Page<Contact> {
    const where: string[] = [];
    const params: Record<string, unknown> = {};
    if (filter.status) { where.push('c.status = @status'); params.status = filter.status; }
    else where.push(`c.status <> 'deleted'`);
    if (filter.listId) {
      where.push('EXISTS (SELECT 1 FROM list_members m WHERE m.contact_id=c.id AND m.list_id=@listId)');
      params.listId = filter.listId;
    }
    const q = filter.query?.trim();
    if (q) {
      const like = (s: string) => `%${s.replace(/[\\%_]/g, '\\$&')}%`;
      const digits = q.replace(/[\s\-()]/g, '');
      // "0300..." must find "+92300..."
      params.q = like(q);
      params.p = like(/^0\d+$/.test(digits) ? '+92' + digits.slice(1) : digits);
      where.push(`(c.name LIKE @q ESCAPE '\\' OR c.company LIKE @q ESCAPE '\\' OR c.email LIKE @q ESCAPE '\\'
        OR c.phone_e164 LIKE @p ESCAPE '\\')`);
    }
    const sort = { name: 'c.name COLLATE NOCASE', createdAt: 'c.created_at', updatedAt: 'c.updated_at' }[filter.sortBy ?? 'name']
      ?? 'c.name COLLATE NOCASE';
    const dir = filter.direction === 'desc' ? 'DESC' : 'ASC';
    const page = paging(filter);
    const w = where.join(' AND ');
    return guard(() => ({
      items: this.db.prepare(`SELECT ${COLS} FROM contacts c WHERE ${w} ORDER BY ${sort} ${dir}, c.id LIMIT @limit OFFSET @offset`)
        .all({ ...params, ...page }) as Contact[],
      total: (this.db.prepare(`SELECT COUNT(*) AS n FROM contacts c WHERE ${w}`).get(params) as { n: number }).n,
      ...page,
    }));
  }
}
