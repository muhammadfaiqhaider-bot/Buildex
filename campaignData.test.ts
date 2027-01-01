import { expect, test } from 'vitest';
import { eligible, stepError } from './campaignData';

const person = { name: 'A', phone: '+92 300 0000000', tag: 'Retail' };
const draft = { id: '', name: 'Eid', listId: 'l', message: 'Hi', plannedAt: '2020-01-01T10:00', status: 'draft' as const };

test('only consented list members are eligible', () => {
  const contacts = [{ ...person, id: '1', consent: 'granted' as const }, { ...person, id: '2', consent: 'opted_out' as const }, { ...person, id: '3', consent: 'granted' as const }];
  expect(eligible(contacts, { id: 'l', name: 'L', memberIds: ['1', '2'] }).map(c => c.id)).toEqual(['1']);
});

test('blocks an empty audience and a past time', () => {
  expect(stepError(1, draft, 0)).toContain('consented');
  expect(stepError(3, draft, 1)).toContain('future');
});
