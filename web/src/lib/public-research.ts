import fields from '../generated/fields.json';
import boards from '../generated/public-board-mappings.json';
import { psqSteps } from '../generated/error-manager-context.json';
import { searchErrorCodes } from './code-search';

export const publicResearchLabels = {
  diagnostic: 'Diagnostics',
  board: 'Board mappings',
  field: 'NOR fields',
  sequence: 'Power sequences',
} as const;

export type PublicResearchKind = keyof typeof publicResearchLabels;
export type PublicResearchScope = 'all' | PublicResearchKind;
export type PublicFinding = {
  id: string;
  title: string;
  context: string;
  facts: string[];
  diagnostics?: string[];
  source?: string;
};

const codeHex = (input: string) => input.trim().replace(/^0x/i, '').toUpperCase();
const codeValue = (input: string) => Number.parseInt(codeHex(input), 16);
const contains = (query: string, ...facts: string[]) => facts.some(fact => fact.toLowerCase().includes(query));
const sequenceRows = Object.entries(psqSteps).map(([step, title]) => {
  const id = `0x${Number(step).toString(16).toUpperCase().padStart(4, '0')}`;
  return { id, title, context: `PSQ step ${id}`, facts: [] };
});

export function findPublicResearch(input: string, scope: PublicResearchScope): { kind: PublicResearchKind; rows: PublicFinding[] }[] {
  const query = input.trim().toLowerCase();
  const hex = codeHex(input);
  const groups: { kind: PublicResearchKind; rows: PublicFinding[] }[] = [];
  if (scope === 'all' || scope === 'diagnostic') groups.push({
    kind: 'diagnostic',
    rows: searchErrorCodes(query).map(entry => ({
      id: `${entry.code}/${entry.mask ?? 'exact'}/${entry.scope}`,
      title: entry.label,
      context: [entry.code, entry.publicCode, entry.scope, entry.confidence].filter(Boolean).join(' · '),
      facts: [...new Set([entry.evidence, ...(entry.parameterDetails ?? []), ...(entry.limitations ?? []),
        ...(entry.confirmedRepairs?.map(repair => [repair.board, repair.fault, repair.outcome].join(' · ')) ?? [])].filter(Boolean))],
      diagnostics: [entry.code],
      source: entry.source,
    })),
  });
  if (scope === 'all' || scope === 'board') groups.push({
    kind: 'board',
    rows: boards.filter(board => contains(query, board.board, board.reference, board.category,
      ...board.connections.flatMap(link => [link.signal, link.route, link.net ?? ''])) ||
      /^[\dA-F]{8}$/.test(hex) && board.diagnostics.some(link => ((codeValue(hex) & codeValue(link.mask)) >>> 0) === codeValue(link.code)))
      .map(board => ({
        id: board.id, title: `${board.reference} · ${board.category}`, context: board.board,
        facts: [...board.connections.map(link => [link.signal, link.route, link.net].filter(Boolean).join(' · ')), ...board.qualifications,
          ...board.diagnostics.map(link => `${link.code}/${link.mask} · ${link.basis}`)],
        diagnostics: [...new Set(board.diagnostics.map(link => link.code))], source: board.source,
      })),
  });
  if (scope === 'all' || scope === 'field') groups.push({
    kind: 'field',
    rows: fields.filter(field => contains(query, field.field_name, field.partition, field.virtual_offset, field.data_type_and_endianness) ||
      /^[\dA-F]{4}$/.test(hex) && codeValue(hex) === codeValue(field.virtual_offset)).map(field => ({
      id: `${field.virtual_offset}:${field.field_name}`, title: field.field_name,
      context: `${field.partition} · ${field.virtual_offset} · ${Number.parseInt(field.width, 16)} bytes`,
      facts: [field.data_type_and_endianness, field.access_direction, field.evidence_classification],
    })),
  });
  if (scope === 'all' || scope === 'sequence') groups.push({
    kind: 'sequence', rows: sequenceRows.filter(row => contains(query.replace(/^psq\s+/, ''), row.id, row.title)),
  });
  return groups;
}
