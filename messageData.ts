// PROPOSED message contract + DEMO rows. No message here was ever sent.
export const states = ['queued','submitted','sent','delivered','read','failed'] as const;
export type State = (typeof states)[number];
export interface Message { id: string; contact: string; campaign: string; state: State; at: string }
const mix: State[] = ['read','delivered','read','sent','failed','delivered','queued','read','submitted'];
export const demoMessages: Message[] = Array.from({ length: 34 }, (_, i) => ({
  id: `m${i}`, contact: ['Ayesha Khan','Bilal Ahmed','Sana Malik','Hira Shah','Nida Aslam'][i % 5],
  campaign: i % 3 ? 'Sample: seasonal offer' : 'Sample: order update',
  state: mix[i % mix.length], at: `2026-12-${String(31 - Math.floor(i / 5)).padStart(2, '0')}`,
}));
export const loadDemoMessages = async () => demoMessages;
