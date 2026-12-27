import { expect, it } from 'vitest';
import { findPublicResearch } from '../src/lib/public-research';

it('uses the public registry and links a masked code to its board evidence', () => {
  const results = findPublicResearch('0x80870001', 'all');
  expect(results.find(group => group.kind === 'diagnostic')?.rows[0].diagnostics).toContain('80870001');
  const board = results.find(group => group.kind === 'board')?.rows[0];
  expect(board?.context).toBe('EDM-010');
  expect(board?.facts).toContain('Physical event trigger unverified.');
  expect(board?.facts.some(fact => fact.includes('R4002'))).toBe(true);
});

it('searches public NOR definitions and PSQ steps without a console image', () => {
  const [fields] = findPublicResearch('0x0B20', 'field');
  expect(fields.rows.some(row => row.title === 'errorManagerSlot01EventCode')).toBe(true);
  const [sequences] = findPublicResearch('204A', 'sequence');
  expect(sequences.rows.some(row => row.context === 'PSQ step 0x204A')).toBe(true);
});

it('does not generalize a board mapping to another revision', () => {
  const [other] = findPublicResearch('EDM-020', 'board');
  expect(other.rows).toEqual([]);
  const [board] = findPublicResearch('R4002', 'board');
  expect(board.rows.map(row => row.context)).toEqual(['EDM-010']);
});
