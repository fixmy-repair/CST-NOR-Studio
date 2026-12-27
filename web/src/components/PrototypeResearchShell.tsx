import { useState, type ReactNode } from 'react';
import { ArrowLeft, ChevronDown, CircuitBoard, Globe2, HeartHandshake, Menu, type LucideIcon } from 'lucide-react';
import type { ResearchShellActions } from './ResearchNavigation';
import '../styles/research.css';
import '../styles/research-prototype.css';

export default function PrototypeResearchShell<Section extends string>({
  sections, current, onChange, children, tools, back, action, connected, trail, onCredits,
}: ResearchShellActions & {
  sections: readonly { id: Section; label: string; icon: LucideIcon }[];
  current: Section;
  onChange: (section: Section) => void;
  children: ReactNode;
  action: ReactNode;
  connected: boolean;
  trail?: string;
  onCredits: () => void;
}) {
  const [mobileMenu, setMobileMenu] = useState(false);
  const primary = sections.slice(0, 7);
  const catalogs = sections.slice(7).filter(section => section.id !== 'credits');

  const sectionLink = ({ id, label, icon: Icon }: typeof sections[number]) => <button key={id} type="button"
    className={`nav-item${id === current ? ' active' : ''}`} aria-current={id === current ? 'page' : undefined}
    onClick={() => { onChange(id); setMobileMenu(false); }}>
    <Icon size={19} aria-hidden="true"/>{label}{id === current && <span className="nav-indicator" aria-hidden="true"/>}
  </button>;

  return <div className="research-layout research-prototype">
    <aside className={`sidebar${mobileMenu ? ' open' : ''}`} id="research-navigation">
      <div className="brand"><div className="brandmark"><CircuitBoard size={25} aria-hidden="true"/></div>
        <div><strong>PS5 Research</strong><span>STUDIO</span></div></div>
      <div className="workspace-label">WORKSPACE</div>
      <nav aria-label="Research sections">{primary.map(sectionLink)}</nav>
      {!!catalogs.length && <details className="research-tools" open={catalogs.some(item => item.id === current) || undefined}>
        <summary>Reference catalogs <ChevronDown size={16} aria-hidden="true"/></summary>
        <nav aria-label="Reference catalogs">{catalogs.map(sectionLink)}</nav>
      </details>}
      {!!tools?.length && <details className="research-tools"><summary>NOR tools <ChevronDown size={16} aria-hidden="true"/></summary>
        <nav aria-label="NOR tools">{tools.map(({ label, icon: Icon, open }) =>
          <button type="button" key={label} className="nav-item" onClick={open}><Icon size={19} aria-hidden="true"/>{label}</button>)}</nav>
      </details>}
      <div className="sidebar-footer">
        <div className="privacy"><Globe2 size={19} aria-hidden="true"/><div><strong>Public workspace</strong><small>Hosted research database</small></div></div>
        <button type="button" className="nav-item" onClick={() => { onCredits(); setMobileMenu(false); }}><HeartHandshake size={18}/> Credits</button>
      </div>
    </aside>
    {mobileMenu && <button type="button" className="scrim" aria-label="Close navigation" onClick={() => setMobileMenu(false)}/>}
    <div className="main">
      <header>
        <button type="button" className="icon-btn mobile-only" aria-label={mobileMenu ? 'Close navigation menu' : 'Open navigation'}
          aria-expanded={mobileMenu} aria-controls="research-navigation" onClick={() => setMobileMenu(value => !value)}><Menu size={22}/></button>
        <div className="breadcrumb"><span>Research workspace</span><span className="slash" aria-hidden="true">/</span>
          <strong>{trail ?? sections.find(item => item.id === current)?.label}</strong></div>
        <div className="header-actions">
          {back && <button type="button" className="btn" onClick={back.open}><ArrowLeft size={16}/>{back.label}</button>}
          <span className="sync"><span className={`sync-dot ${connected ? 'online' : 'offline'}`} aria-hidden="true"/>
            {connected ? 'Database connected' : 'Connecting'}</span>
          {action}
        </div>
      </header>
      <div className="content">{children}</div>
    </div>
  </div>;
}
