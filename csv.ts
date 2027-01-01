export const isPhone = (v: string) => /^\+\d[\d ]{8,17}$/.test(v);
export const phoneKey = (v: string) => v.replace(/ /g, '');

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  const s = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n') + '\n';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (s[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === ',' || ch === '\n') {
      row.push(cell.trim().replace(/^'(?=[=+\-@])/, '')); cell = '';
      if (ch === '\n') { if (row.some(Boolean)) rows.push(row); row = []; }
    } else cell += ch;
  }
  if (quoted) throw new Error('A quoted value is never closed.');
  return rows;
}

export interface ImportRow { line: number; name: string; phone: string; tag: string; problem?: string }
export function readContacts(text: string, existing: string[]): ImportRow[] {
  const [head = [], ...body] = parseCsv(text);
  const col = (n: string) => head.findIndex(h => h.toLowerCase() === n);
  if (col('name') < 0 || col('phone') < 0) throw new Error('The first row must have Name and Phone columns.');
  if (body.length > 1000) throw new Error('Import up to 1,000 contacts at a time.');
  const seen = new Set(existing.map(phoneKey));
  return body.map((r, i) => {
    const name = r[col('name')] ?? '', phone = r[col('phone')] ?? '', tag = r[col('tag')] || 'Imported';
    const problem = !name ? 'Missing name' : !isPhone(phone) ? 'Invalid number' : seen.has(phoneKey(phone)) ? 'Duplicate number' : undefined;
    if (!problem) seen.add(phoneKey(phone));
    return { line: i + 2, name, phone, tag, problem };
  });
}
