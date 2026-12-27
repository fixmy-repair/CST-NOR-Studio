import { lookupErrorManagerCode } from '../lib/codes';

const evidenceDirectory = 'https://github.com/fixmy-repair/CST-NOR-Studio/blob/main/docs/evidence/';
export const evidenceLink = (file: string) => evidenceDirectory + file + '.md';

export interface RegistryComponent {
  id: string;
  name: string;
  edm: string;
  location: string;
  nets: string;
  notes: string;
  url: string;
  caseEvidence: string[];
}

type RegistryRow = [name: string, edm: string, location: string, nets: string, notes: string, evidence: string, ...related: string[]];

const registryRows: RegistryRow[] = [
  ['IC7002', 'EDM-010 / EDM-020 (reported applicability)', 'Reference designator IC7002', 'GP_I2C_SCL, GP_I2C_SDA', 'A PMIC investigation recorded an RT5126 marking and the fatal status 80940410. Confirm the component and pinout for the physical revision.', 'pmic-fatal-status-80940410', 'pmic-fatal-status-80940410'],
  ['Flash controller', 'Board dependent', 'Reference designator unconfirmed', 'ScCmd response and boot readiness', '808710xx reports a response byte. 80870003 records a boot-readiness failure. Both need board and fault context.', '808710xx', 'flash-controller-replacement-80870003', 'edm-044-repeated-80871060'],
  ['SSD controller', 'Board dependent', 'Reference designator unconfirmed', '', 'Several replacements on an EDM-033 left the early initialization fault unchanged.', 'edm-033-early-init-ssd-replacements', 'edm-033-early-init-ssd-replacements'],
  ['NOR', 'CFI-1000/1100 and EDM-04X research', '2 MiB NOR, NVS at 0x1C4000–0x1CFFFF', 'EMC and USB-PDC A/B banks, NVS integrity spans', 'Keep the original read and its board context when comparing a donor image. Active slots and stored records can differ.', 'nor-change-evidence', 'edm-044-nor-read-86000005', 'edm-044-two-donor-boot-comparison'],
  ['EMC', 'Firmware-version dependent', 'Logical NOR images A 0x004000 and B 0x082000', 'UART diagnostic records and power sequences', 'Firmware observations are build-scoped. Interpret a stored code with its PSQ step, boot behavior, and other records.', 'emc-psq', 'edm-044-repeated-80871060'],
  ['VRM / XDPE', 'EDM-033 investigation', 'Reference designator unconfirmed', 'XDPE controller path (reported)', 'The load-shutdown case recorded E2E00619. The failing rail or phase was unresolved.', 'edm-033-load-shutdown-e2e00619', 'edm-033-load-shutdown-e2e00619'],
  ['AW-XM501', 'EDM-044 recipient', 'Wireless module', 'WLAN / Bluetooth', 'The recipient module marking was observed during the donor NOR investigation. The donor outcome belongs to that individual board.', 'edm-044-two-donor-boot-comparison', 'edm-044-two-donor-boot-comparison'],
  ['Wi-Fi / Bluetooth', 'EDM-020, EDM-044 and CFI-1115A research', 'Module location varies by board', 'WLAN and Bluetooth NVS records', 'An EDM-020 report records a successful module replacement. The Slim comparison documents a separate outcome involving a donor image.', 'board-mapping-case-evidence', 'edm-020-wireless-repair-report', 'slim-wifi-failure-donor-observation'],
  ['RTD2175P', 'EDM-044 (observed marking)', 'HDMI transmitter', 'VERDE stored HDMI profile', 'The stored HDMI selector describes the configured profile. A hardware inspection establishes the fitted part.', 'hdmi-profile', 'edm-044-two-donor-boot-comparison'],
  ['BD / EMC', 'Hardware revision unspecified', 'Drive detection, power and communication', 'Device power flag and Error Manager log mirrors', '80C0012C is a detach event. Nearby 8093xxxx records have a reported correlation with uncertain meaning.', 'stored-disc-drive-event-correlation', 'stored-disc-drive-event-correlation'],
  ['SoC', 'Board dependent', 'Main APU / SoC', 'Sonics interconnect, SB-TSI/I²C and VRM', 'Interconnect, synchronization, and status records establish context for the investigation. The diagnosis requires board measurements.', 'emc-psq', 'repeated-sync-and-thermal-events'],
  ['Thermal', 'Case specific', 'APU / heatsink / liquid metal', 'SoC and ambient readings', 'An early 808D0000 record has its own timing and temperature context. Erased or missing telemetry is kept distinct from a measured reading.', 'early-808d0000-thermal-event', 'early-808d0000-thermal-event', 'repeated-sync-and-thermal-events'],
];

export const registryComponents: RegistryComponent[] = registryRows.map(([name, edm, location, nets, notes, file, ...related], index) =>
  ({ id: `registry-${index}`, name, edm, location, nets, notes, url: evidenceLink(file), caseEvidence: related.map(evidenceLink) }));

export interface ResearchFinding {
  title: string;
  code?: string;
  sequence?: string;
  notes: string;
  source: string;
  outcome: string;
  url: string;
}

export interface ResearchCollection {
  id: string;
  title: string;
  scope: string;
  findings: ResearchFinding[];
}

type CodeFinding = [code: string, title: string, evidence: string, sequence?: string];
const observedCodes: CodeFinding[] = [
  ['80871060', 'Flash Controller ScCmd response byte 0x60', '808710xx', '2039'],
  ['80871055', 'ScCmd response-byte family', '808710xx'],
  ['80870003', 'Flash Controller boot-readiness failed', 'flash-controller-replacement-80870003'],
  ['80940410', 'Main-SoC PMIC fatal status', 'pmic-fatal-status-80940410'],
  ['80810001', 'Broad early initialization error', '80810001-edm010', '2039'],
  ['80800023', 'OS-requested fatal shutdown', 'recurring-80800023-shutdown'],
  ['80800000', 'OS/kernel fatal shutdown', 'emc-psq'],
  ['80830061', 'Main SoC sync flood', 'repeated-sync-and-thermal-events'],
  ['808B00FF', 'Correlated subsequent failure', 'emc-psq'],
  ['B0088108', 'Sonics/interconnect error', 'emc-psq'],
  ['C0020303', 'APU SB-TSI/I²C historical report', 'emc-psq'],
  ['808D0000', 'Thermal shutdown', 'early-808d0000-thermal-event', '217B'],
  ['80950000', 'Thermal-associated event', 'repeated-sync-and-thermal-events'],
  ['E2E00619', 'VRM phase controller reported label', 'edm-033-load-shutdown-e2e00619'],
  ['80C0012C', 'BD drive detached', 'stored-disc-drive-event-correlation'],
  ...['80930110', '80931113', '80931103', '80931133', '80931163'].map((code): CodeFinding =>
    [code, 'BD-correlated retained event', 'stored-disc-drive-event-correlation']),
  ['80000009', 'Historical retained event', 'emc-psq'],
  ...['808300F1', '808E8001', '808E0109', '808E810A', '80050000'].map((code): CodeFinding =>
    [code, 'Mapping unresolved', 'emc-psq']),
  ['86000005', 'NOR corruption reported classification', 'edm-044-nor-read-86000005'],
];

function finding(title: string, notes: string, file: string, outcome = 'Supporting'): ResearchFinding {
  return { title, notes, source: 'Research evidence', outcome, url: evidenceLink(file) };
}

export const researchCollections: ResearchCollection[] = [
  {
    id: 'error-manager',
    title: 'ErrorManager / EMC — code definitions, replay and research limits',
    scope: 'Firmware-backed interpretations, observed events, and unresolved mappings. Review the console case independently of the stored code.',
    findings: [
      ...observedCodes.map(([code, title, file, sequence]) => {
        const definition = lookupErrorManagerCode(code);
        return {
          title: `${code} · ${title}`, code, sequence,
          notes: definition?.evidence || 'Recorded in the research collection. The cause remains unresolved.',
          source: 'ErrorManager catalog', outcome: definition?.confidence ?? 'Inconclusive', url: evidenceLink(file),
        };
      }),
      finding('808710xx family and power policy', 'The response-byte family and the policy applied by the matched firmware are separate observations.', '808710xx'),
      finding('PSWloader / EAP cross-reference status', 'The stage association remains open. Interpret logs in the context of the observed boot sequence.', 'emc-psq', 'Inconclusive'),
    ],
  },
  {
    id: 'nor-nvs',
    title: 'NOR / NVS — layout and checksum research',
    scope: 'Verified NOR layout, redundant banks, checksum spans, and stored configuration fields.',
    findings: [
      finding('Verified additive checksums', 'The public evidence describes the protected spans and the applicable additive checks.', 'nor-change-evidence'),
      finding('Mapped identity and state locations', 'The NVS catalog distinguishes observed stored fields and interpretations supported by browser and desktop parsers.', 'nor-change-evidence'),
      finding('Redundant firmware banks and log mirror', 'Compare the primary and alternate stored log records in their physical bank context.', 'nor-error-manager-records'),
      finding('HDMI profile differences and USB-C candidate', 'The converter preserves the possible USB-C profile while updating the two verified EMC checksum spans.', 'hdmi-profile'),
      finding('UART and stored NOR observations', 'Live UART records and stored NOR records have different capture paths. Record how each diagnostic was obtained.', 'nor-error-manager-records'),
    ],
  },
];
