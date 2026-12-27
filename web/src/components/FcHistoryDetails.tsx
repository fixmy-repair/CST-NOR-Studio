import { powerFields } from '../generated/error-codes.json';
import type { FcHistory } from '../lib/fc-history';
import type { ErrorRecord } from '../lib/nor';

const {savedCommands:scope,transferTimeout,scCmd} = powerFields;
const hex = (value:number,width=8) => value.toString(16).toUpperCase().padStart(width,'0');

function comparison(command:FcHistory,records:readonly ErrorRecord[]) {
  const rtc = command.RtcCounterRaw;
  if (!rtc || rtc===0xffffffff) return 'RTC unavailable for comparison.';
  const same = records.filter(record=>record.RtcCounterRaw===rtc);
  if (!same.length) return 'No matching RTC in this Error Manager copy.';
  const possible = same.filter(record=>{
    const step = hex(record.PowerSequenceStepIdRaw,4);
    return hex(command.TransferResult)===transferTimeout.result && record.ErrorEventCode===0x80810001 &&
      scCmd.steps.includes(step) && !transferTimeout.suppressed.includes(step) &&
      scope.requestExamples[step as keyof typeof scope.requestExamples]?.kind===command.Kind;
  });
  const slots = same.map(r=>r.Index).join(', ');
  return 'Same RTC in '+(same.length===1?'slot ':'slots ')+slots+'. '+(possible.length
    ? 'Possible 80810001 timeout path at '+possible.map(r=>'slot '+r.Index+' · Last Seq '+hex(r.PowerSequenceStepIdRaw,4)).join(', ')+'. Same boot unverified.'
    : 'Time alone cannot link these records.');
}

export function FcHistoryDetails({commands,records}:{commands?:readonly FcHistory[]; records:readonly ErrorRecord[]}) {
  if (!commands?.length) return null;
  return <details className="worker-response uart-match">
    <summary>Flash Controller saved commands ({commands.length})</summary>
    <p>Saved log {scope.category} · Reviewed EMC {scope.versions[0]}–{scope.versions.at(-1)}.
      The cached request may predate the failure. These slots are separate from the boot records counted by 8089.</p>
    {commands.map(cmd=>{
      const kind = scope.kinds[cmd.Kind===1?'1':'2'];
      const timeout = hex(cmd.TransferResult)===transferTimeout.result;
      const example = Object.entries(scope.requestExamples).find(([,e])=>
        e.kind===cmd.Kind && e.words[0]===cmd.FirstRequestWord && e.words[1]===cmd.SecondRequestWord);
      return <div key={cmd.Copies[0].PhysicalOffset}>
        <strong>RTC {hex(cmd.RtcCounterRaw)} · Transfer {hex(cmd.TransferResult)}{timeout && ' · Timeout'}</strong>
        <small>Kind {cmd.Kind} · Request cache {kind.request} · Status bytes {cmd.StatusBytes}</small>
        <small>Cached words {hex(cmd.FirstRequestWord)} {hex(cmd.SecondRequestWord)}</small>
        {example && <small>Matches the PSQ {example[0]} request example. The failing step may differ.</small>}
        {cmd.Copies.map(copy=><small key={copy.PhysicalOffset}>
          {copy.Selected?'Selected log':'Other copy'} {copy.PhysicalOffset<0x121000?'A':'B'} · Format {copy.Format} · Slot {copy.Slot} · 0x{hex(copy.PhysicalOffset)}
        </small>)}
        <small>{comparison(cmd,records)}</small>
      </div>;
    })}
    <small>{scope.source}</small>
  </details>;
}
