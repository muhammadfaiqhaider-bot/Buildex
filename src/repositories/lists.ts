import type { Db } from '../database';
import { fail, guard } from '../errors';
import type { ContactList, NewList } from '../types';
import { newId, now, optional, required } from '../util';

const SELECT = `SELECT l.id, l.name, l.description, l.created_at AS createdAt, l.updated_at AS updatedAt,
  (SELECT COUNT(*) FROM list_members m WHERE m.list_id=l.id) AS memberCount FROM contact_lists l`;

export class ContactListRepository {
  constructor(private db: Db) {}

  findById(id: string): ContactList | null {
    return guard(() => (this.db.prepare(`${SELECT} WHERE l.id=?`).get(id) as ContactList) ?? null);
  }
  list(): ContactList[] {
    return guard(() => this.db.prepare(`${SELECT} ORDER BY l.name, l.id`).all() as ContactList[]);
  }
  create(input: NewList): ContactList {
    const id = newId(), at = now();
    const name = required(input.name, 'List name'), d = optional(input.description, 'Description');
    return guard(() => {
      this.db.prepare('INSERT INTO contact_lists VALUES (?,?,?,?,?)').run(id, name, d, at, at);
      return this.findById(id)!;
    });
  }
  update(id: string, patch: Partial<NewList>): ContactList {
    return guard(() => {
      const l = this.findById(id);
      if (!l) return fail('NOT_FOUND', 'List not found.');
      this.db.prepare('UPDATE contact_lists SET name=?, description=?, updated_at=? WHERE id=?').run(
        patch.name === undefined ? l.name : required(patch.name, 'List name'),
        patch.description === undefined ? l.description : optional(patch.description, 'Description'), now(), id);
      return this.findById(id)!;
    });
  }
  delete(id: string): void {
    guard(() => {
      if (!this.db.prepare('DELETE FROM contact_lists WHERE id=?').run(id).changes) fail('NOT_FOUND', 'List not found.');
    });
  }
  /** All or nothing. Adding an existing member is harmless. */
  addContacts(listId: string, contactIds: string[]): void {
    guard(() => this.db.transaction(() => {
      if (!this.findById(listId)) fail('NOT_FOUND', 'List not found.');
      const exists = this.db.prepare(`SELECT 1 FROM contacts WHERE id=? AND status<>'deleted'`);
      const add = this.db.prepare('INSERT INTO list_members VALUES (?,?,?) ON CONFLICT DO NOTHING');
      for (const id of contactIds) {
        if (!exists.get(id)) fail('NOT_FOUND', 'Contact not found.');
        add.run(listId, id, now());
      }
    }).immediate());
  }
  removeContacts(listId: string, contactIds: string[]): void {
    guard(() => this.db.transaction(() => {
      const del = this.db.prepare('DELETE FROM list_members WHERE list_id=? AND contact_id=?');
      for (const id of contactIds) del.run(listId, id);
    }).immediate());
  }
}
