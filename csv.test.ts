import { expect, test } from 'vitest';
import { readContacts } from './csv';

test('validates rows and skips duplicates', () => {
  const rows = readContacts('\uFEFFName,Phone\r\n"Khan, Ali","\'+92 300 1111111"\r\nSame,+923001111111\r\n,+92 300 2222222\r\nBad,0300', []);
  expect(rows.map(r => r.problem)).toEqual([undefined, 'Duplicate number', 'Missing name', 'Invalid number']);
  expect(rows[0]).toMatchObject({ name: 'Khan, Ali', phone: '+92 300 1111111', tag: 'Imported' });
});

test('rejects a file without the required columns', () => {
  expect(() => readContacts('a,b\n1,2', [])).toThrow('Name and Phone');
});
