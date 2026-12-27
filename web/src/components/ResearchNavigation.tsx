import type { ReactNode } from 'react';
import { ArrowLeft, ChevronDown, CircuitBoard, type LucideIcon } from 'lucide-react';
import '../styles/research.css';

export interface ResearchTool {
  label: string;
  icon: LucideIcon;
  open: () => void;
}

export interface ResearchShellActions {
  tools?: readonly ResearchTool[];
  back?: { label: string; open: () => void };
}

export default function ResearchNavigation<Section extends string>({ sections, current, onChange, children, footer, disabled,
  tools, back, action, connection, summary, title, trail, primarySectionCount, hideHeading }: ResearchShellActions & {
  sections: readonly { id: Section; label: string; icon: LucideIcon }[];
  current: Section;
  onChange: (section: Section) => void;
  children: ReactNode;
  title: string;
  trail?: string;
  summary?: string;
  footer?: ReactNode;
  disabled?: boolean;
  action?: ReactNode;
  connection?: string;
  primarySectionCount?: number;
  hideHeading?: boolean;
}) {
  const primary = sections.slice(0, primarySectionCount ?? sections.length);
  const more = sections.slice(primary.length);
  const sectionLink = ({ id, label, icon: Icon }: typeof sections[number]) => <button key={id} type="button" className="research-nav-link"
    aria-current={id === current ? 'page' : undefined} disabled={disabled && id !== current}
    onClick={() => onChange(id)}><Icon size={18} aria-hidden="true"/>{label}</button>;
  return <div className="research-layout">
    <aside className="research-rail">
      <div className="research-rail-title">
        <span className="research-brand-icon"><CircuitBoard size={22} aria-hidden="true"/></span>
        {primarySectionCount ? <span><strong>PS5 Research</strong><small>STUDIO</small></span>
          : <span><strong>C.S.T. NOR Studio</strong><small>PS5 Research</small></span>}
      </div>
      {primarySectionCount && <span className="research-workspace-label">Workspace</span>}
      <nav aria-label="Research sections">{primary.map(sectionLink)}</nav>
      {!!more.length && <details className="research-tools" open={more.some(item => item.id === current) || undefined}>
        <summary>Reference catalogs <ChevronDown size={16} aria-hidden="true"/></summary>
        <nav aria-label="Reference catalogs">{more.map(sectionLink)}</nav>
      </details>}
      {!!tools?.length && <details className="research-tools">
        <summary>NOR tools <ChevronDown size={16} aria-hidden="true"/></summary>
        <nav aria-label="NOR tools">
          {tools.map(({ label, icon: Icon, open }) => <button key={label} type="button" className="research-nav-link"
            disabled={disabled} onClick={open}><Icon size={18} aria-hidden="true"/>{label}</button>)}
        </nav>
      </details>}
      {footer && <div className="research-rail-footer">{footer}</div>}
    </aside>
    <div className="research-main">
      <header className="research-toolbar">
        <span className="research-breadcrumb">Research workspace <span aria-hidden="true">/</span> <strong>{trail ?? sections.find(item => item.id === current)?.label}</strong></span>
        <div className="research-toolbar-actions">
          {back && <button type="button" className="button" disabled={disabled} onClick={back.open}><ArrowLeft size={16}/>{back.label}</button>}
          {connection && <span className="research-connection"><i aria-hidden="true"/>{connection}</span>}
          {action}
        </div>
      </header>
      <div className="research-content">
        {!hideHeading && <header className="research-page-heading"><h1>{title}</h1>{summary && <p>{summary}</p>}</header>}
        {children}
      </div>
    </div>
  </div>;
}

export function ResearchStats({ items }: { items: readonly { label: string; value: number; icon: LucideIcon }[] }) {
  return <dl className="research-stats">
    {items.map(({ label, value, icon: Icon }) => <div className="card research-stat" key={label}>
      <dt><span className="research-stat-icon"><Icon size={19} aria-hidden="true"/></span>{label}</dt>
      <dd>{value.toLocaleString()}</dd>
    </div>)}
  </dl>;
}
