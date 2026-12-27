import {accessStatus} from '../generated/error-codes.json';

const fields = accessStatus.pcieLinks.sample;
export const sampleInputs = [
  ['link','Link state','0150'], ['config','Speed and width','1090'],
  ['flags','Status','1088'], ['cor','Correctable','1210'], ['unc','Uncorrectable','1204'],
] as const;
export type Sample = Partial<Record<typeof sampleInputs[number][0],string>>;

export function decodePcieSample(input:Sample) {
  const words:Partial<Record<keyof Sample,number>> = {};
  for (const [key,label] of sampleInputs) {
    const raw = input[key]?.trim();
    if (!raw) continue;
    if (!/^(?:0x)?[0-9a-f]{8}$/i.test(raw)) return [label+' needs eight hex digits.'];
    words[key] = parseInt(raw,16);
  }
  const {link,config,flags,cor,unc} = words;
  const result = [];
  if (link !== undefined) {
    const record = fields.recordBits.filter((_,i)=>link & (1<<i)).reverse();
    result.push((link & (1<<29) ? 'Link-up' : 'Link-down')+' · LTSSM '+(fields.stages[link>>>24 & 31] ?? 'unknown'),
      'Record · '+(record.join(' ') || 'NONE'));
  }
  if (config !== undefined) {
    const speed = config>>>16 & 15;
    result.push((speed>=1 && speed<=3 ? 'Gen'+speed : 'Unknown speed')+' · x'+(config>>>20 & 63));
  }
  if (flags !== undefined || cor !== undefined || unc !== undefined) {
    if (flags === undefined || cor === undefined || unc === undefined) {
      result.push('Enter +1088, +1210 and +1204 together to check status.');
    } else {
      const raw = flags>>>16 & 15;
      let filtered = raw;
      if (fields.suppressCorrectableIfSet.includes(cor)) filtered &= ~1;
      if (raw & 8 && fields.suppressUnsupportedAndNonfatalIfUnsupported.includes(unc)) filtered &= ~10;
      const labels = (bits:number)=>fields.flagBits.filter((_,i)=>bits & (1<<i)).reverse().join(', ') || 'none';
      result.push('Raw flags · '+labels(raw), 'After filtering · '+labels(filtered));
    }
  }
  return result;
}
