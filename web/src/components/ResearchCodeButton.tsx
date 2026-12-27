import { recordedCode as researchErrorCode, recordedSequence } from '../community/contract';

export { researchErrorCode };

export function ResearchCodeButton({ code, sequence, onLookup }: {
  code: string;
  sequence?: string;
  onLookup?: (code: string, sequence?: string) => void;
}) {
  const lookup = researchErrorCode(code);
  if (!lookup || !onLookup) return <code>{code}</code>;
  const step = recordedSequence(sequence ?? null);
  return <button type="button" className="research-code-button" onClick={() => onLookup(lookup, step && step !== 'FFFF' && step !== '0000' ? step : undefined)}
    aria-label={`Look up ${lookup} in Research`} title="Look up this code in Research"><code>{code}</code></button>;
}
