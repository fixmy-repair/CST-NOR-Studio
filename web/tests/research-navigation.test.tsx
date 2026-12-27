import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import ErrorCodesPanel from '../src/components/ErrorCodesPanel';
import PublicResearch from '../src/components/PublicResearch';
import Edm010Guide, { ResearchCredits } from '../src/components/Edm010Guide';
import { ErrorManagerPanel } from '../src/components/ErrorManagerPanel';
import { ResearchCodeButton } from '../src/components/ResearchCodeButton';
import { UartErrorList } from '../src/components/UartErrorList';
import { parseErrorRecords } from '../src/lib/nor';
import { parseUartErrorReply } from '../src/lib/uart-error-record';

it('offers the same Research lookup for a stored NOR error and the corresponding UART reply', () => {
  const raw = 'OK 00000000 C0020303 193E9A42 FFFF00F6 10000000 217B 0004 FFFF FFFF';
  const image = new Uint8Array(0x1300).fill(0xff);
  new DataView(image.buffer).setUint32(0xb00, 0xc0020303, true);
  const records = parseErrorRecords(image);
  const onLookup = () => {};
  const nor = renderToStaticMarkup(<ErrorManagerPanel records={records} bank="Primary/A" headingRef={null}
    onBankChange={() => {}} onLookup={onLookup} onCapture={() => {}}/>);
  const reply = parseUartErrorReply(raw)!;
  const uart = renderToStaticMarkup(<UartErrorList records={[{...reply, slot: 0, raw}]} onLookup={onLookup} onCapture={() => {}}/>);
  expect(nor).toContain('aria-label="Look up C0020303 in Research"');
  expect(uart).toContain('aria-label="Look up C0020303 in Research"');
  expect(nor).toContain('Review NOR slot 0 in Research');
  expect(uart).toContain('Review reply in Research');
  expect(uart).toContain('Find related cases');
  expect(renderToStaticMarkup(<ErrorCodesPanel query={raw} onSearch={() => {}} onResearch={onLookup}/>)).toContain('Find related research');
});

it('keeps erased markers and unparsed replies out of the Research lookup', () => {
  for (const marker of ['FFFFFFFF', '0x00000000', 'invalid']) {
    expect(renderToStaticMarkup(<ResearchCodeButton code={marker} onLookup={() => {}}/>)).not.toContain('<button');
  }
  const invalid = renderToStaticMarkup(<ErrorCodesPanel query="OK 0000 not-a-record" onSearch={() => {}} onResearch={() => {}}/>);
  expect(invalid).not.toContain('Find related research');
});

it('opens Research on Overview and preserves the direct error lookup workflow', () => {
  const onDiagnostic = () => {};
  const overview = renderToStaticMarkup(<PublicResearch initialCode="" onDiagnostic={onDiagnostic}/>);
  expect(overview).toContain('aria-current="page"');
  expect(overview).toContain('Research toolkit');
  expect(overview).toContain('>Sign in</a>');
  expect(overview).toContain('Credits');
  expect(overview).not.toContain('GitHub evidence');
  expect(overview).not.toContain('Find a code or research topic');
  const lookup = renderToStaticMarkup(<PublicResearch initialCode="80871055" onDiagnostic={onDiagnostic}/>);
  expect(lookup).toContain('aria-current="page"');
  expect(lookup).toContain('value="80871055"');
  expect(lookup).toContain('Flash Controller');
  expect(lookup).toContain('Find community cases for');
  expect(lookup).toContain('Browse ErrorManager findings');
  expect(lookup).not.toContain('github.com');
  const raw = renderToStaticMarkup(<PublicResearch initialCode="private raw log 80871055" onDiagnostic={onDiagnostic}/>);
  expect(raw).not.toContain('Find community cases for');
});


it('shows the EDM-010 guide, revision-specific clues, credits, and the in-Studio case link', () => {
  const guide = renderToStaticMarkup(<Edm010Guide openCase={() => {}} initialQuery="C3636.1"/>);
  expect(guide).toContain('EDM-010 Bench Guide');
  expect(guide).toContain('C3636.1');
  expect(guide).toContain('IC7002 marking needs confirmation');
  expect(guide).toContain('case=c0adc9e4-aebf-402c-8940-cf0908e8092c');
  expect(guide).not.toContain('github.com');
  const credits = renderToStaticMarkup(<ResearchCredits/>);
  expect(credits).toContain('TY Khan / TYKhan.Tech');
  expect(credits).toContain('https://www.facebook.com/Pkznl');
});
