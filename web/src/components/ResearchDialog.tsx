import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

export default function ResearchDialog({ title, children, busy = false, onClose }: {
  title: string;
  children: ReactNode;
  busy?: boolean;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    return () => element.close();
  }, []);
  return <dialog ref={dialog} className="research-dialog" aria-label={title} onCancel={event => {
    event.preventDefault();
    if (!busy) onClose();
  }}>
    <div className="research-dialog-heading">
      <h2>{title}</h2>
      <button className="button" type="button" aria-label="Close dialog" disabled={busy} onClick={onClose}><X size={18}/></button>
    </div>
    {children}
  </dialog>;
}
