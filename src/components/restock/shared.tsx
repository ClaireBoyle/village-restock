'use client';
import { useLayoutEffect, useRef, useState } from 'react';
import { Icon, type IconName } from '@/components/Icon';
import type { AreaStatus } from '@/lib/restock-logic';
import type { CatDepartment } from '@/lib/catalogue-types';

export const initials = (n: string) =>
  n.replace(/[^A-Za-z ]/g, '').split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || n.slice(0, 1).toUpperCase();

export type BadgeState = 'ok' | 'warn' | 'bad' | 'info' | 'skip' | 'none';
const ICON: Record<BadgeState, IconName> = { ok: 'check', warn: 'up', bad: 'warn', info: 'half', skip: 'skip', none: 'circle' };

export function Badge({ st, children, icon }: { st: BadgeState; children: React.ReactNode; icon?: IconName }) {
  return <span className={`badge s-${st}`}><Icon name={icon ?? ICON[st]} />{children}</span>;
}

export const AREA_BADGE: Record<AreaStatus, BadgeState> = { not_started: 'none', in_progress: 'info', complete: 'ok', skipped: 'skip' };
export const AREA_LABEL: Record<AreaStatus, string> = { not_started: 'Not started', in_progress: 'In progress', complete: 'Complete', skipped: 'Skipped' };

export const timeOf = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }).toLowerCase() : '';

export function DeptBand({ d, sub, right }: { d: CatDepartment; sub?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="dband">
      <span className="dicon" aria-hidden="true"><Icon name={d.icon} /></span>
      <div className="dt">
        {d.groupLabel ? <p className="eyebrow">{d.groupLabel}</p> : null}
        <h1>{d.shortName}</h1>
        {sub ? <p className="dsub">{sub}</p> : null}
      </div>
      {right}
    </section>
  );
}

/** refill / boh: only for a full restock with upstairs pickups (Gold Class Bar's Refill FOH flow). */
export type Step = 'check' | 'refill' | 'boh' | 'collect' | 'fill' | 'prep' | 'finish';

export function Stages({ kind, current, onGo, refill = false, fill = false, prep = false }: { kind: 'full' | 'quick' | 'area'; current: Step; onGo: (s: Step) => void; refill?: boolean; fill?: boolean;
  /** Gold Class Kitchen full restocks: Prep (what needs prepping tomorrow) before Finish. */
  prep?: boolean }) {
  const labels: [Step, string, string][] = refill
    // Front of house first, grab from upstairs, check upstairs, then the downstairs run.
    // FOH (check the bar), then BOH (the upstairs spots: grab for the bar, then what to bring up), then collect downstairs.
    ? [['check', 'FOH', 'FOH'], ['boh', 'BOH', 'BOH'], ['collect', 'Collect', 'Collect'], ['finish', 'Finish', 'Finish']]
    : [['check', kind === 'full' ? 'Check stock' : kind === 'area' ? 'What’s needed' : 'Pick products', kind === 'quick' ? 'Pick' : 'Check'], ['collect', 'Collect', 'Collect'], ['finish', 'Finish', 'Finish']];
  if (fill) labels.splice(-1, 0, ['fill', 'Fill', 'Fill']);
  if (prep) labels.splice(-1, 0, ['prep', 'Prep', 'Prep']);
  const idx = labels.findIndex(([s]) => s === current);
  return (
    <nav className={`stages ${refill || fill || prep ? 'four' : ''}`} aria-label="Restock steps">
      {labels.map(([s, l, sm], i) => (
        <button key={s} className={`stage ${i === idx ? 'on' : i < idx ? 'done' : ''}`} onClick={() => onGo(s)} aria-current={i === idx ? 'step' : undefined}>
          <span className="n">{i < idx ? <Icon name="check" /> : i + 1}</span><span className="lg">{l}</span><span className="sm">{sm}</span>
        </button>
      ))}
    </nav>
  );
}

export function Ring({ pct, st }: { pct: number; st: BadgeState }) {
  const r = 14, c = 2 * Math.PI * r;
  return (
    <svg className={`progress-ring s-${st}`} viewBox="0 0 36 36" aria-hidden="true">
      <circle className="bg" cx="18" cy="18" r={r} fill="none" strokeWidth="5" />
      <circle cx="18" cy="18" r={r} fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeDasharray={`${c * pct} ${c}`} transform="rotate(-90 18 18)" />
      {st === 'ok' ? <path d="M12.5 18.5l3.8 3.8 7.2-8" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /> : null}
      {st === 'skip' ? <path d="M13 18h10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" /> : null}
    </svg>
  );
}

/**
 * A bar fixed to the bottom of the screen (a sticky bar can get left mid-screen while scrolling on an iPhone), with a
 * spacer of the same height at the end of the page so nothing is hidden behind it. Every bottom bar goes through this.
 */
export function FixedBar({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [h, setH] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setH(Math.ceil(el.getBoundingClientRect().height));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <>
    <div className="dock-space" aria-hidden="true" style={{ height: h }} />
    <div className="dock" ref={ref}>{children}</div>
    </>
  );
}

/** The bottom bar: status on the left, buttons on the right (optionally a progress line and something above it). */
export function Dock({ icon, title, sub, progress, above, children }: { icon: IconName; title: React.ReactNode; sub?: React.ReactNode; progress?: number; above?: React.ReactNode; children: React.ReactNode }) {
  return (
    <FixedBar>
      {above}
      {progress !== undefined ? <div className="dock-bar" aria-hidden="true"><i style={{ width: `${Math.round(Math.min(1, Math.max(0, progress)) * 100)}%` }} /></div> : null}
      <div className="wrap dock-in">
        {/* No status text when there's nothing worth saying (e.g. ready to finish): just the buttons. */}
        {title || sub ? <div className="dock-txt"><Icon name={icon} /><div><b>{title}</b>{sub ? <small>{sub}</small> : null}</div></div> : <span className="dock-txt" />}
        <div className="dock-acts">{children}</div>
      </div>
    </FixedBar>
  );
}

export const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
