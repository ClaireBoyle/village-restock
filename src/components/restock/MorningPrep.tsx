'use client';
// Morning prep handover. The closing team flags what the morning team needs to prep (Prep step and Finish:
// see PrepStep.tsx); nothing flagged is "No morning prep needed". On the Kitchen screen the morning team marks each
// task Done.
import { useEffect, useState } from 'react';
import { Icon } from '@/components/Icon';
import { PREP_KINDS, prepGroupLabel, prepKind, sortedItems, type PrepGroup, type PrepItem, type PrepTask } from '@/lib/prep';
import { localDb, type LocalPrep } from '@/lib/client/local-db';
import { useLive } from '@/lib/client/hooks';
import { importRemotePrep, setPrepDone } from '@/lib/client/prep-store';
import { importRemotePrepChecks, setPrepCheck } from '@/lib/client/prep-check-store';
import type { PrepCheck } from '@/lib/prep';

import { timeOf } from './shared';



/** The handover as the morning team will see it (shown before finishing, and after). */
export function PrepSummary({ handover, title = 'Handover for the morning team' }: { handover: LocalPrep | undefined; title?: string }) {
  return (
    <div className={`prep-sum ${handover ? '' : 'empty'}`} aria-live="polite">
      <h4>{title}</h4>
      {!handover ? <p className="prep-missing"><Icon name="warn" />Not answered yet: tick what&rsquo;s needed, or <b>No morning prep needed</b>.</p>
        : handover.status === 'none' ? <p><Icon name="check" />No morning prep needed</p>
        : <GroupedList items={handover.items} />}
    </div>
  );
}

function GroupedList({ items, render }: { items: PrepItem[]; render?: (i: PrepItem) => React.ReactNode }) {
  const list = sortedItems(items);
  const groups = [...new Set(list.map((i) => i.group))] as PrepGroup[];
  return (
    <>{groups.map((g) => (
      <div key={g} className="prep-sum-g"><h5>{prepGroupLabel(g)}</h5>
        <ul>{list.filter((i) => i.group === g).map((i) => (
          <li key={i.id} data-prep={i.name}>{render ? render(i) : <span><b>{i.name}</b>{i.note ? <small>{i.note}</small> : null}</span>}</li>
        ))}</ul>
      </div>
    ))}</>
  );
}

/**
 * Open or folded, remembered on this device (true = open). Read straight away: the card only shows once this
 * device's handover has loaded, never in the server's first render, so there's no flash of the wrong state.
 */
function useFold(key: string, start = true): [boolean, (v: boolean) => void] {
  const [open, setOpen] = useState(() => {
    try { const v = typeof window === 'undefined' ? null : localStorage.getItem(key); return v === null ? start : v === '1'; } catch { return start; }
  });
  return [open, (v: boolean) => { setOpen(v); try { localStorage.setItem(key, v ? '1' : '0'); } catch { /* private mode */ } }];
}

/**
 * Kitchen screen: last night's handover for the morning team, each task marked Done on its own. Split by the kind
 * of job (Portioning · Cutting · Sauces · Other). The card starts folded; each section folds on its own (remembered
 * on this device).
 */
export function MorningPrepCard({ handover, dateLabel, onDone, sub, foldKey = 'vr-prep' }: { handover: LocalPrep; dateLabel: string; onDone: (itemId: string, done: boolean) => void;
  /** Where it came from, when not only the close (e.g. jobs left for morning on the Prep checklist). */
  sub?: string;
  /** Where the sections' open / folded choices are kept on this device (per department). */
  foldKey?: string }) {
  // The card starts folded each time the screen opens (one line: "Morning prep · 1 of 4 done"); tap to open it.
  const [open, setOpen] = useState(false);
  if (handover.status === 'none') {
    return <section className="prep-card none" aria-label="Morning prep"><Icon name="check" /><div><b>No morning prep needed</b><small>From the {dateLabel} close</small></div></section>;
  }
  const done = handover.items.filter((i) => i.doneAt).length;
  const list = sortedItems(handover.items);
  const sections = PREP_KINDS.map(([k, label]) => ({ k, label, items: list.filter((i) => prepKind(i) === k) })).filter((x) => x.items.length);
  return (
    <section className={`prep-card ${done === handover.items.length ? 'all-done' : ''} ${open ? '' : 'folded'}`} aria-labelledby="prep-card-h">
      <button type="button" className="pc-head" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls="prep-card-body">
        <h2 id="prep-card-h"><Icon name="clock" />Morning prep</h2>
        <span className="pc-n">{done} of {handover.items.length} done</span>
        <Icon name={open ? 'up' : 'down'} />
      </button>
      {open ? (
        <div id="prep-card-body" className="pc-body">
          <p className="pc-sub">{sub ?? <>From the {dateLabel} close{handover.updatedBy ? ` · ${handover.updatedBy}` : ''}</>}</p>
          {sections.map((x) => <PrepSection key={x.k} label={x.label} items={x.items} onDone={onDone} foldKey={`${foldKey}-${x.k}`} />)}
        </div>
      ) : null}
    </section>
  );
}

/** One kind of job (e.g. Cutting), with how many are done; folds away on its own. */
function PrepSection({ label, items, onDone, foldKey }: { label: string; items: PrepItem[]; onDone: (itemId: string, done: boolean) => void; foldKey: string }) {
  const [open, setOpen] = useFold(foldKey);
  const done = items.filter((i) => i.doneAt).length;
  return (
    <div className={`pc-sec ${open ? '' : 'folded'} ${done === items.length ? 'all-done' : ''}`} data-prep-kind={label}>
      <button type="button" className="pc-sec-h" onClick={() => setOpen(!open)} aria-expanded={open}>
        <b>{label}</b>
        <span className="pc-sec-n">{done === items.length ? <><Icon name="check" />{items.length}</> : `${done} of ${items.length}`}</span>
        <Icon name={open ? 'up' : 'down'} />
      </button>
      {open ? (
        <ul>{items.map((i) => (
          <li key={i.id} data-prep={i.name}>
            <div className={`pc-row ${i.doneAt ? 'done' : ''}`}>
              <span className="pc-t"><b>{i.name}</b>{i.note ? <small>{i.note}</small> : null}
                {i.doneAt ? <small className="pc-by">Done{i.doneBy ? ` · ${i.doneBy}` : ''} {timeOf(i.doneAt)}</small> : null}</span>
              {i.doneAt
                ? <button type="button" className="btn small pc-undo" onClick={() => onDone(i.id, false)} aria-label={`Undo done: ${i.name}`}>Undo</button>
                : <button type="button" className="btn small good pc-done" onClick={() => onDone(i.id, true)} aria-label={`Done: ${i.name}`}><Icon name="check" />Done</button>}
            </div>
          </li>
        ))}</ul>
      ) : null}
    </div>
  );
}

/**
 * The Kitchen screen's handover for the morning team: the latest one from a finished restock
 * (last night's, or tonight's once the closing team finishes), plus jobs left for morning on the
 * Prep checklist that service. Brought in from the server so any device sees it, and kept on this
 * device for when there's no connection.
 */
export function MorningPrepHome({ departmentId, today, who, tasks = [] }: { departmentId: string; today: string; who: string; tasks?: PrepTask[] }) {
  const since = shiftDay(today, -1);
  useEffect(() => { void importRemotePrep(departmentId, since); void importRemotePrepChecks(departmentId, since); }, [departmentId, since]);
  const rows = useLive(async () => {
    const list = await localDb().prep.where('departmentId').equals(departmentId).toArray();
    const sessions = new Map((await localDb().sessions.bulkGet(list.map((h) => h.sessionId))).filter(Boolean).map((s) => [s!.id, s!.status]));
    return list.filter((h) => h.tradingDate >= since)
      .filter((h) => /^finished/.test(sessions.get(h.sessionId) ?? h.restockStatus ?? ''))
      .sort((a, b) => b.tradingDate.localeCompare(a.tradingDate) || b.updatedAt.localeCompare(a.updatedAt));
  }, [departmentId, since], [] as LocalPrep[]);
  const left = useLive(async () => (await localDb().prepChecks.where('departmentId').equals(departmentId).toArray()).filter((c) => c.morning && c.tradingDate >= since),
    [departmentId, since], [] as PrepCheck[]);
  // The latest service with anything for the morning team: its handover and its "Leave for morning" jobs together.
  const day = [rows[0]?.tradingDate, ...left.map((c) => c.tradingDate)].filter(Boolean).sort().pop();
  if (!day) return null;
  const h = rows[0]?.tradingDate === day ? rows[0] : undefined;
  const taskOf = new Map(tasks.map((t) => [t.id, t]));
  const inHandover = new Set((h?.status === 'needed' ? h.items : []).flatMap((i) => (i.taskId ? [i.taskId] : [])));
  const extra: PrepItem[] = left.filter((c) => c.tradingDate === day && !inHandover.has(c.taskId) && taskOf.has(c.taskId)).map((c) => ({
    id: `chk:${c.taskId}`, taskId: c.taskId, group: taskOf.get(c.taskId)!.group, name: taskOf.get(c.taskId)!.name, qty: null, note: c.note,
    doneAt: c.morningDoneAt, doneBy: c.morningDoneBy,
  }));
  const items = [...(h?.status === 'needed' ? h.items : []), ...extra];
  const merged: LocalPrep = h && !extra.length ? h : {
    sessionId: h?.sessionId ?? '', departmentId, tradingDate: day, status: items.length ? 'needed' : 'none', items,
    updatedBy: h?.updatedBy ?? null, updatedAt: h?.updatedAt ?? '',
  };
  const dateLabel = new Date(`${day}T12:00:00Z`).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(',', '');
  const onDone = (id: string, done: boolean) => (id.startsWith('chk:')
    ? void setPrepCheck(departmentId, day, id.slice(4), { morningDone: done }, who)
    : h ? void setPrepDone(h.sessionId, id, done, who) : undefined);
  const sub = !h ? `Left for morning on the ${dateLabel} prep checklist` : extra.length ? `From the ${dateLabel} close and prep checklist` : undefined;
  return <MorningPrepCard handover={merged} dateLabel={dateLabel} sub={sub} onDone={onDone} foldKey={`vr-prep-${departmentId}`} />;
}

function shiftDay(d: string, n: number) {
  const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
}
