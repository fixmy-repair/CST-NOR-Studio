import { errlogLayout } from '../generated/error-codes.json';

const info = errlogLayout.upCause;

export function UpCauseDetails({raw, flags}: {raw: number; flags: readonly string[]}) {
  const word = raw.toString(16).toUpperCase().padStart(8, '0');
  if (raw === 0xffffffff) return <small>UpCause FFFFFFFF · Unavailable</small>;
  const revision = 1 << info.revisionBit;
  const noCause = raw === 0 || raw === revision;
  return <details className="worker-response">
    <summary>UpCause {word} · {noCause ? 'No named wake source' : flags.join(' · ')}</summary>
    {!!(raw & (1 << info.mergeBit)) &&
      <small>The EAP bit makes the recorder combine SoC pu_cause with boot_cause.
        The snapshot cannot distinguish the source of each additional bit.</small>}
    {raw >>> 29 ? <small>The upper bits fall outside the format produced by the audited EMC 1.10.2
      and later builders. Their meaning is unknown.</small> : !!(raw & revision) &&
      <small>On audited EMC 1.10.2 and later builds, bit 28 marks revision nibble 2.
        EMC 1.2.3 and 1.6.0 preserve this bit from the source. The word alone cannot identify the board.</small>}
    {noCause && <small>The recorded bits cannot establish what woke the console.</small>}
    <small>Sony documents the main starting factors. The RTC and developer LAN/USB names come
      from the firmware 9.20 power-up cause table.</small>
  </details>;
}
