import { expect, it } from 'vitest';
import { uartChecksum } from '../src/lib/uart-error-record';
import { readUartCaptures } from '../src/research/uart-log-capture';

const reply = 'OK 00000000 80801F12 00000000 FFFF0005 00000100 2013 0036 1F48 0000';
const frame = (text: string) => `${text}:${uartChecksum(text)}`;

it('extracts the recorded code, PSQ and temperatures from a complete UART reply', () => {
  for (const input of [reply, `12:00:00 RX ${frame(reply)}`, `|-(${frame(reply)})`, reply.replace('OK 00000000', '# 00')]) {
    expect(readUartCaptures(input)).toEqual({
      captures: [{ code: '80801F12', sequence: '2013', socTemperatureC: 31.28, ambientTemperatureC: 0 }],
      rejected: 0,
    });
  }
});

it('reads one printed ErrLog record inside a longer pasted transcript', () => {
  const block = ['# [ErrLog]', '# Code       : 80892003', '# Rtc        : 193E9A42', '# PowState   : FFFF00F6',
    '# PowUpCause : 10000000', '# PowSeqNo   : 217B', '# DevPm      : 0004', '# Tempr(SOC) : FFFF', '# Tempr(EXHT): 18B3', '# '];
  const transcript = ['12:00:00 TX geterrlog', ...block.map(line => `12:00:01 RX ${frame(line)}`), '12:00:02 RX OK 00000000'].join('\r\n');
  expect(readUartCaptures(transcript).captures).toEqual([{
    code: '80892003', sequence: '217B', socTemperatureC: null, ambientTemperatureC: 24.7,
  }]);
});

it('keeps distinct records, skips invalid checksums, and treats FFFF readings as missing', () => {
  const newer = reply.replace('80801F12', '80810001').replace('2013 0036 1F48 0000', 'FFFF 0036 FFFF FFFF');
  const invalid = frame(reply).replace('2013', '204A');
  const result = readUartCaptures([reply, frame(reply), frame(newer), invalid, 'OK 00000000 A1B2', 'NG F1001101'].join('\n'));
  expect(result.rejected).toBe(2);
  expect(result.captures).toEqual([
    { code: '80801F12', sequence: '2013', socTemperatureC: 31.28, ambientTemperatureC: 0 },
    { code: '80810001', sequence: '', socTemperatureC: null, ambientTemperatureC: null },
  ]);
});

it('keeps separate events with identical diagnostic fields and different recorded timestamps', () => {
  const later = reply.replace('F12 00000000', 'F12 00000001');
  const { captures } = readUartCaptures([reply, frame(reply), frame(later)].join('\n'));
  expect(captures).toHaveLength(2);
  expect(captures[0]).toEqual(captures[1]);
});
