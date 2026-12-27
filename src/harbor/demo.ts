import type { Row } from './search';

const examples = [
  'Could I get a refund for the duplicate charge?',
  'I can cover the morning shift on Saturday.',
  'Has the blue jacket shipped yet?',
  'I left the meeting notes in the shared folder.',
  'The concert starts at eight. See you there!',
  'How do I get my money back for the second order?',
  'The new build fixed the crash on startup.',
  'I changed the pickup time to noon.',
  'Can you send the invoice again?',
  'Let’s move the game to Sunday afternoon.',
];

export function demoRows(count: number): Row[] {
  const names = ['Support', 'Weekend plans', 'Project notes'];
  return Array.from({ length: count }, (_, i) => ({
    id: String(1000000 - i),
    channel: String(11 + (i % 3)),
    label: names[i % 3],
    author: String(101 + (Math.floor(i / 10) % 3)),
    content: examples[i % examples.length] + ' · ' + (i + 1),
    attachments: [],
    timestamp: new Date(Date.UTC(2026, 0, 1) - 60000 * i).toISOString(),
  }));
}
