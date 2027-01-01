import { randomUUID } from 'node:crypto';
import { fail } from './errors';

export const newId = (): string => randomUUID();
export const now = (): string => new Date().toISOString();

/** Returns E.164. Local Pakistani formats (0300..., 92300...) become +92300... */
export function normalizePhone(raw: string): string {
  let s = String(raw ?? '').trim().replace(/[\s\-().]/g, '');
  if (s.startsWith('00')) s = '+' + s.slice(2);
  else if (s.startsWith('0')) s = '+92' + s.slice(1);
  else if (/^92\d{10}$/.test(s)) s = '+' + s;
  if (!/^\+[1-9]\d{7,14}$/.test(s)) fail('VALIDATION', 'Enter a valid phone number.');
  if (s.startsWith('+92') && !/^\+92[1-9]\d{8,9}$/.test(s)) fail('VALIDATION', 'Enter a valid Pakistani phone number.');
  return s;
}

export function required(value: string | undefined | null, field: string, max = 200): string {
  const v = String(value ?? '').trim();
  if (!v) fail('VALIDATION', `${field} is required.`);
  if (v.length > max) fail('VALIDATION', `${field} is too long.`);
  return v;
}

export function optional(value: string | undefined | null, field: string, max = 1000): string | null {
  const v = String(value ?? '').trim();
  if (v.length > max) fail('VALIDATION', `${field} is too long.`);
  return v || null;
}

export function isoDate(value: string, field: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) fail('VALIDATION', `${field} is not a valid date.`);
  return d.toISOString();
}

export function paging(f: { limit?: number; offset?: number }) {
  const limit = Math.min(Math.max(Math.trunc(f.limit ?? 50) || 50, 1), 500);
  const offset = Math.max(Math.trunc(f.offset ?? 0) || 0, 0);
  return { limit, offset };
}
