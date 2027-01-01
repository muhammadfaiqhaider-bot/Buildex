import { useEffect, useRef, type ReactNode } from 'react';
import type { Consent } from './api';

export const consentLabel: Record<Consent, string> = { granted: 'Consented', unknown: 'No consent yet', opted_out: 'Opted out' };
export const Badge = ({ value }: { value: Consent }) => <span className={`badge ${value}`}>{consentLabel[value]}</span>;
export const Panel = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="panel"><h2>{title}</h2>{children}</section>
);
export const Empty = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="empty"><strong>{title}</strong><p>{children}</p></div>
);
export function Modal({ title, onClose, children }: { title: string; onClose(): void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} onClose={onClose} aria-label={title}><h2>{title}</h2>{children}</dialog>;
}
export const ConsentBar = ({ list }: { list: { consent: Consent }[] }) => (
  <>
    <div className="bar" aria-hidden>
      {(Object.keys(consentLabel) as Consent[]).map(k => (
        <i key={k} className={k} style={{ flexGrow: list.filter(c => c.consent === k).length }} />
      ))}
    </div>
    <div className="legend">
      {(Object.keys(consentLabel) as Consent[]).map(k => (
        <span key={k}><b>{list.filter(c => c.consent === k).length}</b> {consentLabel[k]}</span>
      ))}
    </div>
  </>
);
