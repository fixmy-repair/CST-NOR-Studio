import { errlogLayout } from '../generated/error-codes.json';

const info = errlogLayout.devicePower;

export function DevicePowerDetails({raw, flags}: {raw: number; flags: readonly string[]}) {
  const word = raw.toString(16).toUpperCase().padStart(4, '0');
  if (raw === 0xffff) return <small>Device power FFFF · Unavailable</small>;
  return <details className="worker-response">
    <summary>Device power {word}</summary>
    <small>{flags.join(' · ') || 'No flags set'}</small>
    <small>Bits 0–4 require a stored state of 1. A failed hardware action can still update that state.
      A clear bit alone cannot confirm power is off.</small>
    <small>Bit 0 tracks WLAN/BT reset status. Firmware initializes it with state {info.fatal.initial}.
      Both reset states 3 and 4 leave it clear. No reviewed setter call explains a set bit.</small>
    {!!(raw & 0x60) && <small>Ordinary Error Manager records on EMC {info.extensionVersions.join(', ')} copy
      two cached ablftbit flags to bits 5 and 6. Direct Config 3F records omit them.
      The flags’ physical meaning and this record’s origin are unconfirmed.</small>}
    {!!(raw & info.startup.flag) && <small>The HDMI-CEC flag can be set before the interface opens at step {info.startup.step}.
      It can stay set after a timeout.</small>}
    {!!(raw & 0x14) && <small>EDM-010 and EDM-020 schematics · {raw & 4 ? info.cec : ''} {raw & 16 ? info.supply : ''}
      {' '}The boardview confirms the pins on EDM-010 only. The flags cannot verify a signal or voltage.</small>}
  </details>;
}
