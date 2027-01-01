// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, expect, test } from 'vitest';
import Lists from './Lists';
import { demoLists } from './api';

beforeAll(() => { HTMLDialogElement.prototype.showModal = function () { this.open = true; }; });
afterEach(cleanup);
const contacts = [{ id: '1', name: 'Ayesha Khan', phone: '+92 300 0000000', tag: 'Retail', consent: 'granted' as const }];
const type = (value: string) => fireEvent.change(screen.getByLabelText('List name'), { target: { value } });

test('creates, fills and deletes a list', async () => {
  render(<Lists contacts={contacts} />);
  fireEvent.click(await screen.findByText('New list', { selector: 'button' }));
  type('VIP buyers');
  fireEvent.click(screen.getByText('Save list'));
  await screen.findByText('VIP buyers (0)');
  fireEvent.click(screen.getByLabelText('Ayesha Khan in VIP buyers'));
  await screen.findByText('VIP buyers (1)');
  fireEvent.click(screen.getByText('Delete list', { selector: 'button' }));
  fireEvent.click(screen.getAllByText('Delete list', { selector: 'button' })[1]);
  await screen.findByText('Eid offers (3)');
  expect(screen.queryByText('VIP buyers (1)')).toBeNull();
});

test('rejects blank and duplicate names', async () => {
  expect((await demoLists.save({ name: '  ', memberIds: [] })).ok).toBe(false);
  expect((await demoLists.save({ name: 'eid OFFERS', memberIds: [] })).ok).toBe(false);
});
