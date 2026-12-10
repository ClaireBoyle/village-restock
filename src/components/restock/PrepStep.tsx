'use client';
// Gold Class Kitchen restock: what needs prepping tomorrow.
// * Prep step (between Collect and Finish): "Tap anything that needs prep tomorrow", one grouped checklist.
// * Finish: Morning prep with a count and every flagged task, and + Add prep, which opens the same checklist in place.
// One list behind both: the restock's morning handover (what the morning team sees), which the freezer checks
// (Needs portioning) and the stock rows made in prep (Add prep) fill too. Ticking or unticking here updates those:
// a flag is only ever given once, wherever it's given.
import { useState } from 'react';
import { Icon } from '@/components/Icon';
import { restockPrepGroups, type PrepTask } from '@/lib/prep';
import { EMPTY_ITEM } from '@/lib/restock-logic';
import { localDb } from '@/lib/client/local-db';
import { useLive } from '@/lib/client/hooks';
import { tickPrep } from '@/lib/client/prep-store';
import { setPrepCheck } from '@/lib/client/prep-check-store';
import { setItems } from '@/lib/client/restock-store';
import { Dock } from './shared';
import type { RestockCtx } from './RestockApp';

type Flagged = { key: string; taskId: string | null; name: string };

/** The restock's prep flags: the handover's tasks, plus jobs left for morning on tonight's Prep checklist. */
export function useRestockPrep(ctx: RestockCtx) {
  const { session, who } = ctx;
  const handover = useLive(async () => localDb().prep.get(session.id), [session.id], undefined);
  const morningChecks = useLive(async () => (await localDb().prepChecks.where('[departmentId+tradingDate]').equals([session.departmentId, session.tradingDate]).toArray()).filter((c) => c.morning),
    [session.departmentId, session.tradingDate], []);
  const groups = restockPrepGroups(ctx.prepTasks);
  const fromHandover = handover?.status === 'needed' ? handover.items : [];
  const flaggedIds = new Set<string>([...fromHandover.flatMap((i) => (i.taskId ? [i.taskId] : [])), ...morningChecks.map((c) => c.taskId)]);
  // Each task once, in checklist order (then anything else, e.g. the relish from its shelf), with its full name.
  const order = new Map(groups.flatMap((g) => g.tasks).map((t, i) => [t.id, i]));
  const list: Flagged[] = [];
  const seen = new Set<string>();
  const add = (taskId: string | null, name: string) => {
    const key = taskId ?? `name:${name.toLowerCase()}`;
    if (seen.has(key) || (!taskId && seen.has(`name:${name.toLowerCase()}`))) return;
    seen.add(key); seen.add(`name:${name.toLowerCase()}`);
    list.push({ key, taskId, name });
  };
  for (const i of fromHandover) add(i.taskId, i.name);
  for (const c of morningChecks) { const t = ctx.allPrepTasks.find((x) => x.id === c.taskId); if (t) add(t.id, t.name); }
  const flagged = list.map((f, i) => ({ f, i })).sort((a, b) => (order.get(a.f.taskId ?? '') ?? 1e6) - (order.get(b.f.taskId ?? '') ?? 1e6) || a.i - b.i).map((x) => x.f);

  const toggle = async (task: PrepTask, on: boolean) => {
    await tickPrep(session, task, on, who);
    if (!on && morningChecks.some((c) => c.taskId === task.id)) await setPrepCheck(session.departmentId, session.tradingDate, task.id, { morning: false }, who);
    // The same job's "Add prep" row on the stock check (e.g. vodka sauce on its shelf) follows.
    const rows = ctx.placements.filter((p) => p.prepTaskId === task.id && !p.refillSource && !p.defrost);
    const isOn = (id: string) => ((ctx.items.get(id) ?? EMPTY_ITEM).requestedQty ?? 0) > 0;
    const ups = on ? (rows.some((p) => isOn(p.placementId)) ? [] : rows.slice(0, 1)) : rows.filter((p) => isOn(p.placementId));
    if (ups.length) await setItems(session.id, ups.map((p) => ({ placementId: p.placementId, fields: { requestedQty: on ? 1 : null } })), who);
  };
  return { handover, groups, flaggedIds, flagged, toggle };
}

/** Open or folded per section, remembered on this device; starts open. */
function useFolds(key: string): [Record<string, boolean>, (name: string) => void] {
  const [shut, setShut] = useState<Record<string, boolean>>(() => {
    try { return JSON.parse((typeof window !== 'undefined' && localStorage.getItem(key)) || '{}'); } catch { return {}; }
  });
  return [shut, (name: string) => setShut((s) => {
    const next = { ...s, [name]: !s[name] };
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* private mode */ }
    return next;
  })];
}

/** The grouped checklist: compact text rows, the task on the left and Needs prep on the right; sections fold. */
export function PrepFlagList({ groups, flaggedIds, onToggle, intro = false, foldKey }: {
  groups: ReturnType<typeof restockPrepGroups>; flaggedIds: Set<string>; onToggle: (t: PrepTask, on: boolean) => void; intro?: boolean; foldKey: string;
}) {
  const [shut, fold] = useFolds(foldKey);
  return (
    <div className="ptk">
      {intro ? <p className="ptk-intro">Tap anything that needs prep tomorrow</p> : null}
      {groups.map((g) => {
        const n = g.tasks.filter((t) => flaggedIds.has(t.id)).length;
        const open = !shut[g.name];
        return (
          <section key={g.name} className={`ptk-g ${open ? '' : 'folded'}`} data-group={g.name}>
            <button type="button" className="ptk-h" aria-expanded={open} onClick={() => fold(g.name)}>
              <b>{g.name}</b>
              {n ? <span className="ptk-n">{n} flagged</span> : null}
              <Icon name={open ? 'chevup' : 'chevdown'} />
            </button>
            {open ? (
              <ul>{g.tasks.map((t) => {
                const on = flaggedIds.has(t.id);
                return (
                  <li key={t.id}>
                    <button type="button" className={`ptk-row ${on ? 'on' : ''}`} aria-pressed={on} data-task={t.name} aria-label={`${t.label}: needs prep`}
                      onClick={() => onToggle(t, !on)}>
                      <span className="ptk-t">{t.label}</span>
                      <span className="ptk-tog">{on ? <Icon name="check" /> : null}Needs prep</span>
                    </button>
                  </li>
                );
              })}</ul>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}

/** The Prep step: the checklist, then on to Finish. */
export function PrepStep({ ctx }: { ctx: RestockCtx }) {
  const prep = useRestockPrep(ctx);
  return (
    <>
      <main className="wrap restock-main prep-step">
        {ctx.header}
        <h2 className="prep-title">Morning prep</h2>
        <PrepFlagList groups={prep.groups} flaggedIds={prep.flaggedIds} onToggle={(t, on) => void prep.toggle(t, on)} intro foldKey={`vr-ptk-${ctx.session.departmentId}`} />
      </main>
      <Dock icon="clock" title={prep.flagged.length ? `${prep.flagged.length} flagged for the morning` : 'Nothing flagged yet'}>
        <button className="btn primary big" onClick={() => ctx.go('finish')}>Continue to Finish<Icon name="next" /></button>
      </Dock>
    </>
  );
}

/** Finish: Morning prep (count) and each flagged task once; + Add prep opens the checklist in place. */
export function MorningPrepReview({ ctx, notPrepped = [] }: { ctx: RestockCtx;
  /** Tonight's Prep checklist: marked Needs prep and not done yet, offered as one-tap adds. */
  notPrepped?: PrepTask[] }) {
  const prep = useRestockPrep(ctx);
  const [editing, setEditing] = useState(false);
  const done = () => { setEditing(false); window.setTimeout(() => document.getElementById('morning-prep')?.scrollIntoView({ block: 'start' }), 30); };
  return (
    <section className="prep prep-review" id="morning-prep" aria-labelledby="prep-h">
      <h3 id="prep-h"><Icon name="clock" />Morning prep{prep.flagged.length ? <span className="count">{prep.flagged.length}</span> : null}</h3>
      {editing ? (
        <>
          <PrepFlagList groups={prep.groups} flaggedIds={prep.flaggedIds} onToggle={(t, on) => void prep.toggle(t, on)} foldKey={`vr-ptk-${ctx.session.departmentId}`} />
          <button type="button" className="btn primary prep-done" onClick={done}><Icon name="check" />Done</button>
        </>
      ) : (
        <>
          {prep.flagged.length
            ? <ul className="prep-list">{prep.flagged.map((f) => <li key={f.key} data-prep={f.name}><span className="sr-dot" aria-hidden="true" />{f.name}</li>)}</ul>
            : <p className="prep-empty">No morning prep flagged</p>}
          <button type="button" className="btn prep-add-btn" onClick={() => setEditing(true)}><Icon name="plus" />Add prep</button>
          {notPrepped.some((t) => !prep.flaggedIds.has(t.id)) ? (
            <div className="prep-carry" role="group" aria-label="Still not prepped tonight">
              <p><Icon name="warn" /><span><b>Still not prepped tonight</b> (from the Prep checklist). Add to the morning list?</span></p>
              <div className="prep-carry-btns">
                {notPrepped.filter((t) => !prep.flaggedIds.has(t.id)).map((t) => (
                  <button key={t.id} type="button" className="chip" onClick={() => void prep.toggle(t, true)} aria-label={`Add to morning prep: ${t.name}`}><Icon name="plus" />{t.checklistName?.trim() || t.name}</button>
                ))}
              </div>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
