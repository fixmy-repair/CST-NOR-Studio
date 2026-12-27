const github = 'https://github.com/fixmy-repair/CST-NOR-Studio/blob';
export const publicFieldCatalogPath = 'src/generated/fields.json';

export function norFieldKey(offset: number, name: string) {
  return `0x${offset.toString(16).toUpperCase().padStart(4, '0')}:${name}`;
}

export function isNorFieldKey(input: string) {
  return /^0x[0-9a-f]{4}:[^:\s]+$/i.test(input);
}

export function norFieldResearchUrl(key: string) {
  return `/?${new URLSearchParams({ scope: 'field', q: key })}#research`;
}

export function fieldCatalogRevision(receipt: unknown, expectedHash: string) {
  const { version, source, files } = (receipt ?? {}) as {
    version?: number;
    source?: { kind?: string; repository?: string; commit?: string };
    files?: Record<string, string>;
  };
  if (version !== 1 || source?.kind !== 'github' || source.repository !== 'fixmy-repair/CST-NOR-Studio'
    || typeof source.commit !== 'string' || !/^[0-9a-f]{40}$/.test(source.commit)
    || !/^[0-9a-f]{64}$/.test(expectedHash) || files?.[publicFieldCatalogPath] !== expectedHash) return undefined;
  return `${github}/${source.commit}/web/${publicFieldCatalogPath}`;
}

export function norFieldEvidence(key: string) {
  if (/^0x[0-9a-f]{4}:errorManagerSlot[0-9]{2}\w+$/i.test(key)) {
    return `${github}/main/docs/evidence/nor-error-manager-records.md`;
  }
  if (['0x0062:hdmiTransmitterTypeRaw62', '0x01FE:hwctrlAdditiveChecksumLe16', '0x09BE:hwctrl2AdditiveChecksumLe16',
    '0x00C6:usbCEmbeddedControllerConnectionStatusNot1RegisterProfile', '0x00D0:usbCEmbeddedControllerConnectionStatus1RegisterProfile'].includes(key)) {
    return `${github}/main/docs/evidence/hdmi-profile.md`;
  }
  return undefined;
}
