import { expect, it } from 'vitest';
import { lookupCodeFamilyMask } from '../src/lib/code-search';
import { findPublicResearch, norRecordFieldQuery } from '../src/lib/public-research';

it('keeps family search available when an exact code has its own catalog entry', () => {
  expect(lookupCodeFamilyMask('80871055')).toBe('FFFFFF00');
  expect(lookupCodeFamilyMask('80871060')).toBe('FFFFFF00');
});

it('uses the public registry and links a masked code to its board evidence', () => {
  const results = findPublicResearch('0x80870001', 'all');
  expect(results.find(group => group.kind === 'diagnostic')?.rows[0].diagnostics).toContain('80870001');
  const board = results.find(group => group.kind === 'board')?.rows[0];
  expect(board?.context).toBe('EDM-010');
  expect(board?.facts).toContain('Physical event trigger unverified.');
  expect(board?.facts.some(fact => fact.includes('R4002'))).toBe(true);
  expect(board?.board).toEqual({ revision: 'EDM-010', diagnostics: [
    { code: '80870001', mask: 'FFFFFFFF', basis: 'Firmware-to-pin association: candidate' },
  ] });
  const [memory] = findPublicResearch('8080113A', 'board');
  expect(memory.rows[0]?.board?.diagnostics).toContainEqual(expect.objectContaining({ code: '8080113A', mask: 'FFFFFF00' }));
});

it('searches public NOR definitions and PSQ steps without a console image', () => {
  const [fields] = findPublicResearch('0x0B20', 'field');
  expect(fields.rows.some(row => row.title === 'errorManagerSlot01EventCode')).toBe(true);
  const [sequences] = findPublicResearch('204A', 'sequence');
  expect(sequences.rows.some(row => row.context === 'PSQ step 0x204A')).toBe(true);
});

it('links a NOR record to the catalog fields for that exact slot', () => {
  const location = { slot: 1, virtualOffset: 0x0B20, bank: 'Alternate/B' };
  const query = norRecordFieldQuery(location);
  expect(query).toBe('errorManagerSlot01');
  const [fields] = findPublicResearch(query!, 'field');
  expect(fields.rows.map(row => row.title)).toContain('errorManagerSlot01PowerSequenceStepIdRaw');
  expect(fields.rows.every(row => row.title.startsWith(query!))).toBe(true);
  expect(norRecordFieldQuery({ ...location, virtualOffset: 0x0B40 })).toBeUndefined();
});

it('does not generalize a board mapping to another revision', () => {
  const [other] = findPublicResearch('EDM-020', 'board');
  expect(other.rows).toEqual([]);
  const [board] = findPublicResearch('R4002', 'board');
  expect(board.rows.map(row => row.context)).toEqual(['EDM-010']);
});

it('keeps a shared PSQ step scoped to each firmware image and runtime address', () => {
  const [sequences] = findPublicResearch('PSQ 204A', 'sequence');
  expect(sequences.rows).toHaveLength(1);
  const callbacks = sequences.rows[0].callbacks!;
  const retail1260 = callbacks.find(callback => callback.build.includes('retail 1.26.0'))!;
  expect(retail1260.address).toBe('0010FBEE');
  expect(new Set(callbacks.map(callback => callback.firmware)).size).toBe(callbacks.length);
  expect(new Set(callbacks.map(callback => callback.address)).size).toBeGreaterThan(1);
  const [firmware] = findPublicResearch(retail1260.firmware, 'firmware');
  expect(firmware.rows.map(row => row.fingerprint)).toEqual([retail1260.firmware]);
  const [perImage] = findPublicResearch(retail1260.firmware, 'sequence');
  expect(perImage.rows.find(row => row.id === '0x204A')?.callbacks).toEqual([retail1260]);
});

it('links a flash response code to its reviewed scope without borrowing steps for the power-state report', () => {
  const result = findPublicResearch('80871055', 'all');
  const diagnostic = result.find(group => group.kind === 'diagnostic')!.rows[0];
  expect(diagnostic.callbacks).toHaveLength(13);
  expect(diagnostic.callbacks?.every(callback => callback.build.includes('retail 1.26.0'))).toBe(true);
  expect(result.find(group => group.kind === 'sequence')?.rows).toHaveLength(13);
  const replay = result.find(group => group.kind === 'replay')!.rows.find(row => row.id === 'flash-response-byte');
  expect(replay?.facts).toContain('Internal response family · A30100xx');
  expect(replay?.facts).toContain('Physical console observation · Unverified');
  expect(replay?.evidence?.sha256).toMatch(/^[0-9a-f]{64}$/);
  expect(replay?.links).toContainEqual({ scope: 'sequence', query: 'PSQ 204A', label: 'PSQ 204A' });

  const other = findPublicResearch('80810001', 'all');
  expect(other.find(group => group.kind === 'replay')?.rows.map(row => row.id)).toEqual(['dcdcPoll', 'powerFields']);
  expect(other.find(group => group.kind === 'sequence')?.rows).toEqual([]);
});
