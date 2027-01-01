// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import Activity from './Activity';
import Settings from './Settings';
afterEach(cleanup);
test('filters messages by status', async () => {
  render(<Activity />);
  fireEvent.change(await screen.findByLabelText('Status'), { target: { value: 'failed' } });
  expect(screen.getAllByRole('row').slice(1).every(r => r.textContent!.includes('failed'))).toBe(true);
});
test('shows a retry when loading fails', async () => {
  render(<Activity load={() => Promise.reject(new Error())} />);
  expect((await screen.findByRole('alert')).textContent).toContain('Try again');
});
test('theme checkbox reports the choice', () => {
  const set = vi.fn();
  render(<Settings dark={false} setDark={set} />);
  fireEvent.click(screen.getByRole('checkbox'));
  expect(set).toHaveBeenCalledWith(true);
});
