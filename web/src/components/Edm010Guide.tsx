import { useState } from 'react';
import { CircleHelp, GitBranch, Layers, Search } from 'lucide-react';
import { communityCaseLink } from '../community/contract';
import { edm010GuideUrl, edm010Maps, edm010Rails, edm010References, edm010StandbyCase, railGroups, researchCreditsUrl } from '../research/edm010-guide';
import { PrototypePageHeading, PrototypePanel } from './PrototypeResearchPanels';

export function ResearchCredits() {
  return <>
    <PrototypePageHeading title="Credits"/>
    <PrototypePanel title="TY Khan / TYKhan.Tech">
      <p className="pretext">Compiled and annotated the six EDM-010 reference sheets used for the bench guide. They cover the power tree, both board sides, LED symptoms, HDMI, and UART/SPI NOR.</p>
      <p className="pretext">The sheets identify Fritzchens Fritz as the underlying board photographer and acknowledge IronMod Diag and Admiral Games as reference sources. Studio’s diagrams are original.</p>
      <div className="line wrap">
        <a className="btn" href={edm010GuideUrl}>EDM-010 Bench Guide</a>
        <a className="btn" href={edm010References.tyKhan} target="_blank" rel="noopener noreferrer">TY Khan’s Facebook profile</a>
      </div>
    </PrototypePanel>
    <PrototypePanel title="Manufacturer references">
      <ul>
        <li><a href={edm010References.sonyLights} target="_blank" rel="noopener noreferrer">Sony’s PS5 power indicator guide</a></li>
        <li><a href={edm010References.winbondNor} target="_blank" rel="noopener noreferrer">Winbond W25Q16JV part information</a></li>
      </ul>
    </PrototypePanel>
  </>;
}

export default function Edm010Guide({ openCase, initialQuery = '' }: {
  openCase: (id: string) => void; initialQuery?: string;
}) {
  const [side, setSide] = useState(0);
  const [query, setQuery] = useState(initialQuery);
  const [railGroup, setRailGroup] = useState('');
  const q = query.trim().toLowerCase();
  const rails = edm010Rails.filter(rail => (!railGroup || rail.group === railGroup) &&
    (!q || [rail.name, rail.references, rail.regions, rail.nominal].some(value => value.toLowerCase().includes(q))));
  const map = edm010Maps[side];

  function filterRegion(region: string) {
    setRailGroup('');
    setQuery(region);
    document.getElementById('edm010-rails')?.scrollIntoView({ block: 'start' });
  }

  return <div className="edm-guide">
    <PrototypePageHeading title="EDM-010 Bench Guide"
      summary="Power rails, board regions and diagnostic checkpoints for the EDM-010 revision."
      action={<a className="btn" href={researchCreditsUrl}>Credits and sources</a>}/>
    <PrototypePanel title="Power tree">
      <p className="pretext">This maps supply relationships. Startup order and timing require captures from the same board revision.</p>
      <figure className="edm-power-figure">
        <button type="button" className="edm-power-input" onClick={() => filterRegion('12V_MAIN')}>
          <GitBranch size={17}/> <code>12V_MAIN</code> <small>Input · CN7001</small>
        </button>
        <div className="edm-power-branches">
          <article><h3>Standby</h3><p><code>IC7001</code> supplies <code>5V_EVER</code>. Fused branches feed the SoC, southbridge, Wi-Fi, and SSD controller.</p></article>
          <article><h3>Main / SoC</h3><p><code>IC7107</code> supplies <code>5V_MAIN</code>. Follow the documented <code>3.3V_VRM</code> relationship and check auxiliary domains separately.</p></article>
          <article><h3>Storage / I/O</h3><p><code>F7502</code> feeds the SSD controller branch. HDMI also uses <code>5V_EVER</code>, and the M.2 supply has a separate 12 V branch.</p></article>
        </div>
      </figure>
    </PrototypePanel>
    <PrototypePanel title="Board regions">
      <p className="pretext">Use the printed EDM-010 marking to confirm the revision. The diagram groups regions by side. Use a board reference to confirm physical locations before probing.</p>
      <div className="tabs" aria-label="Board side">{edm010Maps.map((item, index) => <button key={item.side}
        className={side === index ? 'selected' : ''} type="button" aria-pressed={side === index}
        onClick={() => setSide(index)}>{item.side} · {item.label}</button>)}</div>
      <figure className="edm-region-map" aria-label={map.side + ' region diagram'}>
        <figcaption><Layers size={16}/> {map.side} · {map.label}</figcaption>
        <div className="edm-region-grid">{map.regions.map(([region, label]) => {
          const hasRails = edm010Rails.some(rail => rail.regions.includes(region));
          const contents = <><code>{region}</code><span>{label}</span></>;
          return hasRails ? <button type="button" key={region} className="edm-region" onClick={() => filterRegion(region)}>{contents}</button>
            : <div key={region} className="edm-region">{contents}</div>;
        })}</div>
      </figure>
    </PrototypePanel>
    <section className="panel" id="edm010-rails">
      <div className="section-head"><h2>Rail references</h2></div>
      <div className="edm-rail-filters">
        <label className="field"><span><Search size={15}/> Find a rail or reference</span>
          <input type="search" value={query} maxLength={120} onChange={event => setQuery(event.currentTarget.value)}
            placeholder="5V_EVER, IC7107, C3636.1 or A02"/></label>
        <label className="field"><span>Power group</span><select value={railGroup} onChange={event => setRailGroup(event.currentTarget.value)}>
          <option value="">All groups</option>{railGroups.map(group => <option key={group}>{group}</option>)}
        </select></label>
      </div>
      <p className="footnote">Voltages are nominal. Documented references come from the supplied sheets. Unresolved mappings need same-revision confirmation.</p>
      <div className="edm-rail-list">
        {rails.map(rail => <article key={rail.name}>
          <div><code>{rail.name}</code><span>{rail.nominal}</span></div>
          <p>{rail.references}</p>
          <small>{rail.regions} · {rail.status}</small>
        </article>)}
      </div>
      {!rails.length && <p role="status">No rail references match.</p>}
      <p className="pretext"><CircleHelp size={16}/> <strong>IC7002 marking needs confirmation.</strong> TY Khan’s sheet names DA9065. Studio has a separate report with an RT5126 marking. Confirm the fitted part and board revision.</p>
    </section>
    <PrototypePanel title="Diagnostic checkpoints">
      <div className="edm-power-branches">
        <article><h3>Single beep or blue light</h3><p>Record the LED pattern and UART context. Separate cold standby observations from measurements made after the power request. Compare the enable, rail output, and power-good signals on a known-good board of the same revision.</p>
          <a className="text-link" href={communityCaseLink(edm010StandbyCase)} onClick={event => {
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault(); openCase(edm010StandbyCase);
          }}>EDM-010 single beep and no LED</a>
        </article>
        <article><h3>White light, no picture</h3><p>Start with a known-good cable and display. Use the HDMI rail references and check whether hot-plug detection and display identification are present before considering the encoder.</p>
          <button className="text-link" type="button" onClick={() => filterRegion('A04')}>HDMI rail references</button></article>
        <article><h3>UART and SPI NOR</h3><p>Preserve the original error history. Record the PSQ step with each code and compare repeat reads before relying on a NOR image. Verify the fitted flash part before connecting a programmer.</p></article>
      </div>
    </PrototypePanel>
  </div>;
}
