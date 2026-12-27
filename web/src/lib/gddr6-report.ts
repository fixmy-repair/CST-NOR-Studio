// Parse one Oberon inspection block. Never join partial reports or infer missing rows.
type Detail = {kind: 'detail'; umc: number; channel: number; bits: number};
type Summary = {kind: 'summary'; rows: [number, number][]; total: number};

export function parseGddr6Report(text: string): Detail | Summary | undefined {
  if (text.length > 2048) return;
  const lines = text.trim().split(/\r?\n/).map(s => s.trim());
  if (lines.length === 2) {
    const [header, words] = lines;
    if (header.startsWith('[ERROR]:') !== words.startsWith('[ERROR]:')) return;
    const id = /^(?:\[ERROR\]:\s*)?umc\.([0-7])\s+ch\.([01])\s+phy\.([A-H])$/.exec(header);
    const pair = /^(?:\[ERROR\]:\s*)?expect\s+0x([\da-fA-F]{8})\s+actual\s+0x([\da-fA-F]{8})\s+numErrorBits\s+([1-9]\d?)$/.exec(words);
    if (!id || !pair || id[3] !== 'ABCDEFGH'[Number(id[1])]) return;
    let delta = parseInt(pair[1], 16) ^ parseInt(pair[2], 16);
    let bits = 0;
    while (delta) {
      delta &= delta - 1;
      bits++;
    }
    if (bits !== Number(pair[3])) return;
    return {kind: 'detail', umc: Number(id[1]), channel: Number(id[2]), bits};
  }

  if (lines.length !== 8) return;
  const rows: Summary['rows'] = [];
  let total = 0;
  for (const line of lines) {
    const match = /^Umc([0-7])\s+Ch0=\s*(\d{1,10}),\s+Ch1=\s*(\d{1,10})$/.exec(line);
    if (!match || Number(match[1]) !== rows.length) return;
    const a = Number(match[2]), b = Number(match[3]);
    if (a > 0x7fffffff || b > 0x7fffffff) return;
    rows.push([a, b]);
    total += a + b;
  }
  if (total) return {kind: 'summary', rows, total};
}
