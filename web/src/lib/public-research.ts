import fields from '../generated/fields.json';
import boards from '../generated/public-board-mappings.json';
import { psqSteps } from '../generated/error-manager-context.json';
import { searchErrorCodes } from './code-search';
import { isNorFieldKey, norFieldKey } from './nor-field-reference';
import {
  callbacksForCode, callbacksForImage, callbacksForStep, describeCallbacks, firmwareMatches, firmwareName,
  indexedSteps, matchesPublishedCode, publicEmc, type PublicCallback, type PublicEvidenceReference,
  type PeripheralFirmware,
} from './public-emc-evidence';

export const publicResearchLabels = {
  diagnostic: 'Diagnostics',
  board: 'Board mappings',
  field: 'NOR fields',
  sequence: 'Power sequences',
  firmware: 'EMC firmware',
  replay: 'Replay evidence',
} as const;

export type PublicResearchKind = keyof typeof publicResearchLabels;
export type PublicResearchScope = 'all' | PublicResearchKind;
export type NorResearchLocation = { slot: number; virtualOffset: number; bank: string };
type ResearchLink = { scope: 'sequence' | 'firmware' | 'replay'; query: string; label: string };
export type PublicFinding = {
  id: string;
  title: string;
  context: string;
  facts: string[];
  diagnostics?: string[];
  source?: string;
  evidence?: PublicEvidenceReference;
  test?: PublicEvidenceReference | null;
  additionalTests?: PublicEvidenceReference[];
  peripheralFirmware?: PeripheralFirmware;
  callbacks?: PublicCallback[];
  links?: ResearchLink[];
  fingerprint?: string;
  board?: { revision: string; diagnostics: { code: string; mask: string; basis: string }[] };
};

const codeHex = (input: string) => input.trim().replace(/^0x/i, '').toUpperCase();
const codeValue = (input: string) => Number.parseInt(codeHex(input), 16);
const contains = (query: string, ...facts: string[]) => facts.some(fact => fact.toLowerCase().includes(query));
const labels = new Map(Object.entries(psqSteps).map(([step, title]) => [Number(step).toString(16).toUpperCase().padStart(4, '0'), title]));
const sequenceSteps = [...new Set([...labels.keys(), ...indexedSteps])].sort();

export function norRecordFieldQuery({ slot, virtualOffset }: NorResearchLocation) {
  const prefix = `errorManagerSlot${String(slot).padStart(2, '0')}`;
  const anchor = fields.find(field => field.field_name === `${prefix}EventCode`);
  return anchor && codeValue(anchor.virtual_offset) === virtualOffset ? prefix : undefined;
}

const firmwareLink = (image: number): ResearchLink => ({
  scope: 'firmware', query: publicEmc.firmware[image].sha256, label: firmwareName(image),
});

function sequenceRows(query: string, diagnosticCode: string): PublicFinding[] {
  const search = query.replace(/^psq\s+/, '');
  const stepQuery = /^[\dA-F]{4}$/.test(codeHex(search)) ? codeHex(search) : null;
  const related = diagnosticCode ? callbacksForCode(diagnosticCode) : [];
  return sequenceSteps.flatMap(step => {
    if (stepQuery && stepQuery !== step) return [];
    const title = labels.get(step) ?? `PSQ callback ${step}`;
    const callbacks = callbacksForStep(step);
    const matched = related.length ? related.filter(row => row.step === step)
      : !search || contains(search, step, `0x${step}`, title) ? callbacks
      : callbacks.filter(row => firmwareMatches(row.image, search) || contains(search, row.address, `0x${row.address}`));
    if (!matched.length && (related.length || !contains(search, step, `0x${step}`, title))) return [];
    return [{
      id: `0x${step}`, title, context: `PSQ step 0x${step}`, facts: [],
      callbacks: describeCallbacks(matched), evidence: matched.length ? publicEmc.psqSource : undefined,
    }];
  });
}

function firmwareRows(query: string, diagnosticCode: string): PublicFinding[] {
  const related = diagnosticCode ? new Set(callbacksForCode(diagnosticCode).map(row => row.image)) : null;
  return publicEmc.firmware.flatMap((image, index) => {
    if (related ? !related.has(index) : !firmwareMatches(index, query)) return [];
    const version = [...new Set(image.aliases.map(alias => alias.version))].join(' / ');
    return [{
      id: image.sha256, title: firmwareName(index), context: `${callbacksForImage(index).length} PSQ callbacks`,
      fingerprint: image.sha256, facts: [], evidence: publicEmc.psqSource,
      links: [
        { scope: 'sequence', query: image.sha256, label: `Browse PSQ callbacks for EMC ${version}` },
        ...(publicEmc.replays.some(replay => replay.images.includes(index))
          ? [{ scope: 'replay' as const, query: image.sha256, label: 'Browse replay evidence for this image' }] : []),
      ],
    }];
  });
}

function replayRows(query: string, diagnosticCode: string): PublicFinding[] {
  const step = codeHex(query.replace(/^psq\s+/, ''));
  return publicEmc.replays.filter(row => diagnosticCode ? row.codes.some(code => matchesPublishedCode(diagnosticCode, code))
    : row.steps.includes(step) || contains(query, row.id, row.title, row.confidence, ...row.versions,
      row.peripheralFirmware?.name ?? '', row.peripheralFirmware?.version ?? '', row.peripheralFirmware?.sha256 ?? '')
      || row.images.some(image => firmwareMatches(image, query))).map(row => ({
    id: row.id, title: row.title, context: [row.confidence, row.versions.length ? `EMC ${row.versions.join(', ')}` : '',
      row.peripheralFirmware ? `${row.peripheralFirmware.name} ${row.peripheralFirmware.version}` : ''].filter(Boolean).join(' · '),
    facts: [...row.facts.map(fact => `${fact.label} · ${fact.value}`), ...row.limitations],
    diagnostics: [...new Set(row.codes.map(code => code.code))],
    evidence: row.source, test: row.test, additionalTests: row.additionalTests, peripheralFirmware: row.peripheralFirmware,
    links: [
      ...row.steps.map((sequence): ResearchLink => ({ scope: 'sequence', query: `PSQ ${sequence}`, label: `PSQ ${sequence}` })),
      ...row.images.map(firmwareLink),
    ],
  }));
}

export function findPublicResearch(input: string, scope: PublicResearchScope): { kind: PublicResearchKind; rows: PublicFinding[] }[] {
  const query = input.trim().toLowerCase();
  const exactField = isNorFieldKey(query);
  const hex = codeHex(input);
  const diagnosticCode = /^[\dA-F]{8}$/.test(hex) ? hex : '';
  const groups: { kind: PublicResearchKind; rows: PublicFinding[] }[] = [];
  if (scope === 'all' || scope === 'diagnostic') groups.push({
    kind: 'diagnostic',
    rows: searchErrorCodes(query).map(entry => {
      const registered = codeHex(entry.code);
      const code = diagnosticCode && (registered === diagnosticCode || entry.mask &&
        matchesPublishedCode(diagnosticCode, { code: registered, mask: entry.mask })) ? diagnosticCode : registered;
      const callbacks = callbacksForCode(code);
      return {
        id: `${entry.code}/${entry.mask ?? 'exact'}/${entry.scope}`,
        title: entry.label,
        context: [entry.code, entry.publicCode, entry.scope, entry.confidence].filter(Boolean).join(' · '),
        facts: [...new Set([entry.evidence, ...(entry.parameterDetails ?? []), ...(entry.limitations ?? []),
          ...(entry.confirmedRepairs?.map(repair => [repair.board, repair.fault, repair.outcome].join(' · ')) ?? [])].filter(Boolean))],
        callbacks: describeCallbacks(callbacks),
        links: publicEmc.replays.some(replay => replay.codes.some(match => matchesPublishedCode(code, match)))
          ? [{ scope: 'replay', query: code, label: 'Browse related replay evidence' }] : [],
        diagnostics: [entry.code],
        source: entry.source,
      };
    }),
  });
  if (scope === 'all' || scope === 'board') groups.push({
    kind: 'board',
    rows: boards.filter(board => contains(query, board.board, board.reference, board.category,
      ...board.connections.flatMap(link => [link.signal, link.route, link.net ?? ''])) ||
      board.diagnostics.some(link => matchesPublishedCode(diagnosticCode, link)))
      .map(board => ({
        id: board.id, title: `${board.reference} · ${board.category}`, context: board.board,
        facts: [...board.connections.map(link => [link.signal, link.route, link.net].filter(Boolean).join(' · ')), ...board.qualifications],
        diagnostics: [...new Set(board.diagnostics.map(link => link.code))], source: board.source,
        board: { revision: board.board, diagnostics: board.diagnostics.flatMap(link => !diagnosticCode
          ? [link] : matchesPublishedCode(diagnosticCode, link) ? [{ ...link, code: diagnosticCode }] : []) },
      })),
  });
  if (scope === 'all' || scope === 'field') groups.push({
    kind: 'field',
    rows: fields.filter(field => exactField
      ? norFieldKey(codeValue(field.virtual_offset), field.field_name).toLowerCase() === query
      : contains(query, field.field_name, field.partition, field.virtual_offset, field.data_type_and_endianness) ||
        /^[\dA-F]{4}$/.test(hex) && codeValue(hex) === codeValue(field.virtual_offset)).map(field => ({
      id: norFieldKey(codeValue(field.virtual_offset), field.field_name), title: field.field_name,
      context: `${field.partition} · ${field.virtual_offset} · ${Number.parseInt(field.width, 16)} bytes`,
      facts: [field.data_type_and_endianness, field.access_direction, field.evidence_classification],
    })),
  });
  if (scope === 'all' || scope === 'sequence') groups.push({ kind: 'sequence', rows: sequenceRows(query, diagnosticCode) });
  if (scope === 'all' || scope === 'firmware') groups.push({ kind: 'firmware', rows: firmwareRows(query, diagnosticCode) });
  if (scope === 'all' || scope === 'replay') groups.push({ kind: 'replay', rows: replayRows(query, diagnosticCode) });
  return groups;
}
