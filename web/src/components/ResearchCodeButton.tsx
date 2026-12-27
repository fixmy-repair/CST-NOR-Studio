export function researchErrorCode(raw: string | null) {
  const code = raw?.trim().replace(/^0x/i, '').toUpperCase();
  return code && /^[A-F0-9]{8}$/.test(code) && code !== '00000000' && code !== 'FFFFFFFF' ? code : null;
}

export function ResearchCodeButton({ code, onLookup }: { code: string; onLookup?: (code: string) => void }) {
  const lookup = researchErrorCode(code);
  if (!lookup || !onLookup) return <code>{code}</code>;
  return <button type="button" className="research-code-button" onClick={() => onLookup(lookup)}
    aria-label={`Look up ${lookup} in Research`} title="Look up this code in Research"><code>{code}</code></button>;
}
