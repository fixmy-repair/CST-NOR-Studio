import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

export default function ResearchDialog({ title, children, busy = false, className = '', onClose }: {
  title: string;
  children: ReactNode;
  busy?: boolean;
  className?: string;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    return () => element.close();
  }, []);
  return <dialog ref={dialog} className={`dialog research-dialog ${className}`} aria-label={title} onClick={event => {
    if (!busy && event.target === event.currentTarget) {
      const bounds = event.currentTarget.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose();
    }
  }} onCancel={event => {
    event.preventDefault();
    if (!busy) onClose();
  }}>
    <div className="dialog-head">
      <h2>{title}</h2>
      <button className="icon-btn" type="button" aria-label="Close dialog" disabled={busy} onClick={onClose}><X size={20}/></button>
    </div>
    {children}
  </dialog>;
}
