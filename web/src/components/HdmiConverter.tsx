import { useEffect, useState } from 'react';
import type { NorEnginePort } from '../lib/engine';
import type { HdmiSource, HdmiTarget } from '../lib/hdmi-conversion';

interface Props {
  engine: NorEnginePort;
  sourceSha256: string;
  clean: boolean;
  disabled: boolean;
  onDownload: (name: string, bytes: BlobPart, mime?: string) => void;
}

const chipNames: Record<HdmiTarget, string> = {
  verde: 'Realtek RTD2175P',
  flava3: 'Panasonic/Nuvoton MN864739',
};
const interposerDocs = 'https://techmeow.app/ps5-hdmi-tool/';

function HdmiHardwareChecks({target}: {target: HdmiTarget}) {
  return <details className="hdmi-hardware-checks">
    <summary>Hardware checklist and test-point maps</summary>
    <ol>
      <li><strong>Confirm the repair.</strong> Check the board revision and read the part marking on the fitted HDMI chip.
        Match the target to that part. Read the console’s NOR twice, compare the reads, and keep the original backup.</li>
      <li><strong>Check continuity with AC disconnected.</strong> Inspect pin 1 alignment and check for bridges, lifted pads,
        and unintended shorts. {target === 'flava3'
          ? 'For a Tech MeoW interposer, check continuity across both solder layers at the mapped points. Pages 4–5 show the Realtek footprint and pages 6–7 show the installed interposer.'
          : 'For a direct-fit Realtek, use the Realtek footprint on pages 4–5 to check the mapped points.'}</li>
      <li><strong>Verify the flash.</strong> Write the verified export after the hardware checks and confirm the programmer’s
        readback matches it. Disconnect the programmer before powering the console.</li>
      <li><strong>Check power and video.</strong> {target === 'flava3'
        ? 'On the Tech MeoW interposer, page 9 shows the U1 test points. Measure to ground for about 3.3 V at IN (pin 1), 0.9 V at EN (pin 3), and 1.8 V at OUT (pin 5).'
        : 'On the Realtek footprint shown in the map, check the 3.3 V and 0.9 V rails against ground.'}
        {' '}Test with a known-good HDMI cable and display. If video is missing, check HPD with the display connected,
        confirm reset releases and I²C lines idle high, and use an oscilloscope to check SYSCLK.</li>
    </ol>
    {target === 'verde' && <p>Panasonic to Realtek has passed file verification. Hardware testing is pending for this direction.</p>}
    <div className="button-row">
      <a className="button" href={interposerDocs + 'pdf/mapa-de-pontos-interposer-en.pdf'} target="_blank" rel="noopener noreferrer">Test point map (English PDF)</a>
      <a className="button" href={interposerDocs + 'pdf/mapa-de-pontos-interposer-pt.pdf'} target="_blank" rel="noopener noreferrer">Test point map (Portuguese PDF)</a>
      <a className="button" href={interposerDocs + 'en/guia/'} target="_blank" rel="noopener noreferrer">Tech MeoW installation guide</a>
    </div>
  </details>;
}

export function HdmiConverter({engine, sourceSha256, clean, disabled, onDownload}: Props) {
  const [source, setSource] = useState<HdmiSource | null>(null);
  const [target, setTarget] = useState<HdmiTarget>('flava3');
  const [working, setWorking] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void engine.request('validate-hdmi', {sourceSha256}).then(value => {
      if (active) {
        setSource(value);
        setTarget(value.configuration === 'flava3' ? 'verde' : 'flava3');
      }
    }).catch(() => {
      if (active) setError('Couldn’t check this NOR. Reopen the dump and try again.');
    }).finally(() => {
      if (active) setWorking(false);
    });
    return () => { active = false; };
  }, [engine, sourceSha256]);

  const currentChip = source?.storedType === 'Verde' ? chipNames.verde
    : source?.storedType === 'Flava3' ? chipNames.flava3 : 'Unrecognized';
  const alreadyConfigured = !!source && !source.problem && source.configuration === target;
  const canConvert = clean && !!source && !source.problem && !alreadyConfigured;
  const selectTarget = (value: HdmiTarget) => {
    setTarget(value);
    setError('');
  };
  const downloadConvertedNor = async () => {
    setWorking(true);
    setError('');
    try {
      const {outputSha256} = await engine.request('preview-hdmi', {sourceSha256, target});
      const {bytes, manifest} = await engine.request('export-hdmi', {sourceSha256, outputSha256, target});
      onDownload(manifest.outputPath, bytes);
    } catch {
      setError('Couldn’t verify the converted NOR. Reopen the original dump and try again.');
    } finally {
      setWorking(false);
    }
  };

  return <section aria-labelledby="hdmi-converter-heading" aria-busy={working}>
    <h3 id="hdmi-converter-heading">Swap HDMI configuration</h3>
    <p>Choose the HDMI chip fitted to the board and download a converted copy of your NOR.</p>
    <div className="hdmi-configuration">
      <dl>
        <dt>Current NOR profile</dt>
        <dd>{source ? currentChip : working ? 'Checking NOR…' : 'Unavailable'}</dd>
      </dl>
      <label htmlFor="hdmi-target">Convert to
        <select id="hdmi-target" value={target} disabled={disabled || working || !source}
          onChange={event => selectTarget(event.currentTarget.value as HdmiTarget)}>
          <option value="verde">{chipNames.verde}</option>
          <option value="flava3">{chipNames.flava3}</option>
        </select>
      </label>
    </div>
    {source?.problem && <p className="notice">{source.configuration
      ? 'This dump can’t be converted. Open the original 2 MiB NOR or check the Integrity tab.'
      : 'This dump uses an unsupported HDMI profile.'}</p>}
    {!clean && <p className="notice">Revert the current edits or reopen the original dump before converting HDMI.</p>}
    {clean && alreadyConfigured && <p role="status">The NOR already matches the selected chip.</p>}
    <div className="button-row footer-actions">
      <button className="button primary" disabled={disabled || working || !canConvert} onClick={() => void downloadConvertedNor()}>
        {working && source ? 'Converting…' : 'Download converted NOR'}
      </button>
    </div>
    {error && <p className="notice danger-notice" role="alert">{error}</p>}
    <HdmiHardwareChecks target={target}/>
  </section>;
}
