import type { DiagnosticCapture } from '../research/diagnostic-capture';

export default function ResearchCaptureDetails({ capture }: { capture: DiagnosticCapture }) {
  const recordedAt = 'recordedAt' in capture ? capture.recordedAt : undefined;
  return <dl className="research-hit-context" aria-label="Capture provenance">
    <div><dt>Source</dt><dd>{capture.source}</dd></div>
    {capture.source === 'NOR Error Manager' && <>
      <div><dt>NOR copy</dt><dd>{capture.bank}</dd></div>
      <div><dt>Slot index in copy</dt><dd>{capture.slot}</dd></div>
      <div><dt>NVS offset</dt><dd><code>0x{capture.virtualOffset.toString(16).toUpperCase().padStart(4, '0')}</code></dd></div>
      <div><dt>Normalized NOR SHA-256</dt><dd><code>{capture.imageSha256}</code></dd></div>
    </>}
    {capture.source === 'UART reply' && capture.index !== undefined && <div><dt>UART read index</dt><dd>{capture.index}</dd></div>}
    {recordedAt && <div><dt>Console record time</dt><dd><time dateTime={recordedAt}>{recordedAt}</time></dd></div>}
    <div><dt>Capture SHA-256</dt><dd><code>{capture.sha256}</code></dd></div>
  </dl>;
}
