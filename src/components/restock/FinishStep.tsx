'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from '@/components/Icon';
import {
  EXCEPTION_REASONS, EMPTY_ITEM, SHORT_REASONS, activePlacements, areaStatus, collectPlacements, collectionLines, exceptions, isChecked, isRequired,
  isShortage, lineGot, lineInfo, lineState, pendingRefills, restockOutcomes, type CollectionLine, type ItemState, type StockOutcome,
} from '@/lib/restock-logic';
import { useLive } from '@/lib/client/hooks';
import { localDb } from '@/lib/client/local-db';
import { setPrep } from '@/lib/client/prep-store';
import { PrepSummary } from './MorningPrep';
import { MorningPrepReview } from './PrepStep';
import { PendingRefills } from './KitchenRows';
import { formatQty, round2 } from '@/lib/restock-math';
import { finishSession, reopenSession, setItems, updateLocalSession } from '@/lib/client/restock-store';
import { useSyncStatus } from '@/lib/client/hooks';
import { AREA_BADGE, AREA_LABEL, Badge, Dock, plural, timeOf } from './shared';
import type { RestockCtx } from './RestockApp';

/**
 * Before finishing: only what needs doing, plus the shortages that will be
 * reported (the rest is under "Show full summary").
 * After finishing: the full record for managers, ready to copy.
 */
export function FinishStep({ ctx }: { ctx: RestockCtx }) {
  const { view, session, items, recorded, areaRecords, who, placements } = ctx;
  const sync = useSyncStatus();
  const [exOpen, setExOpen] = useState(false);
  const [exReason, setExReason] = useState<string | null>(null);
  const [note, setNote] = useState(session.note ?? '');
  const noteTimer = useRef<number | undefined>(undefined);
  // Keep the draft on this device, so leaving the screen doesn't lose it.
  const editNote = (v: string) => {
    setNote(v);
    window.clearTimeout(noteTimer.current);
    noteTimer.current = window.setTimeout(() => void updateLocalSession(session.id, { note: v }), 400);
  };
  useEffect(() => () => window.clearTimeout(noteTimer.current), []);
  const finalNote = note.trim() ? note.trim() : null;
  // "Completed by": starts with the name already entered for this run; a change is kept on this device
  // (also if staff leave the run open), and saved with the restock when it's finished.
  const [doneBy, setDoneBy] = useState(session.completedBy ?? (who || session.people[session.people.length - 1] || ''));
  const byTimer = useRef<number | undefined>(undefined);
  const editDoneBy = (v: string) => {
    setDoneBy(v);
    window.clearTimeout(byTimer.current);
    byTimer.current = window.setTimeout(() => void updateLocalSession(session.id, { completedBy: v }), 400);
  };
  useEffect(() => () => window.clearTimeout(byTimer.current), []);
  const [saveError, setSaveError] = useState('');
  /** Finish: the name and comments go with it. If saving fails, nothing typed is lost. */
  const finish = async (reason: string | null) => {
    setSaveError('');
    window.clearTimeout(byTimer.current);
    try {
      await updateLocalSession(session.id, { completedBy: doneBy });
      // Kitchen: nothing flagged for the morning is an answer too ("No morning prep needed" on the Kitchen screen).
      if (prepOn && !(await localDb().prep.get(session.id))) await setPrep(session, 'none', [], who);
      await finishSession(session.id, reason, who, finalNote, doneBy.trim() || null);
      window.scrollTo({ top: 0 });
    } catch {
      setSaveError('Couldn’t save the restock on this device. Nothing was lost: try Finish again.');
    }
  };
  const finished = session.status === 'finished' || session.status === 'finished_exceptions';
  // Morning prep handover (Kitchen full restocks): only what the closer flags during this restock.
  const prepOn = ctx.prepTasks.length > 0 && session.kind === 'full';
  const handover = useLive(async () => (prepOn ? localDb().prep.get(session.id) : undefined), [session.id, prepOn], undefined);
  const ex = finished ? [] : exceptions({ kind: session.kind, view, placements, recordedAreas: recorded, items });
  // Area restocks (e.g. Candy Bar's confection stand) are named after their area.
  const areaName = session.kind === 'area' ? view.areas[0]?.area.name ?? 'Area' : null;
  const emailed = session.kind !== 'quick';

  const covered = activePlacements(session.kind, placements, recorded);
  const lines = collectionLines(collectPlacements(session.kind, placements, recorded), items);
  const notCollected: [string, string][] = [], collected: [string, string][] = [];
  for (const l of lines) {
    const st = lineState(l, items), info = lineInfo(l, items), got = lineGot(l, items);
    if (l.kind === 'task') { (st === 'done' ? collected : notCollected).push([l.productName, st === 'done' ? 'Done' : 'Task not done']); continue; }
    if (got > 0) collected.push([l.productName, formatQty(got, l.unitSingular, l.unitPlural)]);
    if (st !== 'done' && info.reason !== 'insufficient') notCollected.push([l.productName, `${formatQty(round2(l.total - got), l.unitSingular, l.unitPlural)} not collected${info.reason ? ` (${SHORT_REASONS.find((r) => r[0] === info.reason)![1].toLowerCase()})` : ''}`]);
  }
  const displayRule = !!view.department.noneOnDisplay;
  const outcomes = restockOutcomes(session.kind, view, placements, recorded, items, lines);
  // Recorded "couldn't collect" results (access, time, other): not a shortage, but managers should know.
  const incomplete = outcomes.some((o) => o.status === 'not_topped_up' && o.reason);
  const finishReason = (r: string | null) => r ?? (incomplete ? 'Collection incomplete' : null);
  // Products nobody checked, grouped by area ("Fridge 2: Milk, Butter portions")
  const uncheckedByArea = new Map<string, string[]>();
  for (const p of covered) {
    // Only missing target counts: a blank "staff enter" product just wasn't needed.
    if (!isRequired(p) || isChecked(p, items.get(p.placementId) ?? EMPTY_ITEM)) continue;
    uncheckedByArea.set(p.areaName, [...(uncheckedByArea.get(p.areaName) ?? []), p.productName]);
  }

  const list = (rows: [string, string][], empty: string) => rows.length
    ? <ul>{rows.map(([a, b]) => <li key={a + b}><span>{a}</span><span>{b}</span></li>)}</ul> : <p className="muted">{empty}</p>;
  const goTo = (e: (typeof ex)[number]) => {
    if (e.areaId) void updateLocalSession(session.id, { curAreaId: e.areaId });
    ctx.go(e.kind === 'collect' ? 'collect' : 'check');
  };

  // Gold Class Bar: staff can change a status worked out from the checks (only while the restock is open).
  const correct = finished ? undefined : (o: StockOutcome, st: NonNullable<ItemState['statusOverride']>) =>
    void setItems(session.id, (o.placementIds ?? []).map((placementId) => ({ placementId, fields: { statusOverride: st === o.auto ? null : st } })), who);
  const { board, lastNight } = useBoard(view.department.id, session.id, session.status === 'open');
  // Gold Class Bar and Kitchen: what was short at the last full restock, by product (to say "Out last night too").
  const gold = view.department.theme === 'gold';
  // Gold Class Kitchen: its own Finish layout (shortages as two-line rows, history behind a chevron).
  const kitchen = view.department.name.trim().toLowerCase() === 'gold class kitchen' || (view.department.shortName ?? '').trim().toLowerCase() === 'kitchen';
  // Collection lines nobody has recorded a result for yet (the same count as the "not fully collected" exception).
  const leftToCollect = lines.filter((l) => { const st = lineState(l, items); return st === 'todo' || st === 'part'; });
  const lastShort = gold && lastNight?.items.length
    ? { label: isDayBefore(lastNight.date, session.tradingDate) ? 'last night' : 'last time', byName: new Map(lastNight.items.map((i) => [i.productName.toLowerCase(), i.status])) } : undefined;
  const report = kitchen ? <KitchenShortages outcomes={outcomes} board={board} last={lastNight} lastLabel={lastShort?.label} onCorrect={correct}
    empty={!finished ? 'No shortages flagged tonight' : undefined} /> : <StockReport outcomes={outcomes} displayRule={displayRule} onCorrect={correct} board={board} lastShort={lastShort} grouped={displayRule || gold} terse={gold}
    empty={gold && !finished ? 'No shortages flagged tonight' : undefined} />;
  // Gold Class Bar and Kitchen: what the last restock flagged that isn't flagged tonight, folded under one row.
  const lastNightList = gold && !finished ? <PreviousShortages last={lastNight} outcomes={outcomes} lines={lines} items={items} /> : null;

  const details = (
    <div className="sum">
      {session.kind === 'full' ? (
        <section className="sum-card"><h3><Icon name="check" />Areas</h3>
          <ul>{view.areas.map(({ area, placements: ps }) => {
            const st = areaStatus(recorded.get(area.id), ps, items);
            return <li key={area.id}><span>{area.name}</span><span><Badge st={AREA_BADGE[st]}>{st === 'skipped' ? `Skipped: ${areaRecords.get(area.id)?.skipReason ?? ''}` : AREA_LABEL[st]}</Badge></span></li>;
          })}</ul></section>
      ) : null}
      <section className="sum-card"><h3><Icon name="circle" />Unfinished</h3>
        {notCollected.length === 0 && uncheckedByArea.size === 0 ? <p className="muted">Nothing.</p> : null}
        {notCollected.length ? list(notCollected, '') : null}
        {[...uncheckedByArea].map(([area, names]) => (
          <p key={area} className="unchecked-row"><b>Not checked in {area}:</b> {names.join(', ')}</p>
        ))}
      </section>
      <section className="sum-card"><h3><Icon name="box" />Collected</h3>{list(collected, 'Nothing yet.')}</section>
    </div>
  );

  return (
    <>
      <main className="wrap restock-main">
        {ctx.header}

        {finished ? (
          <>
            <div className={`finish-meta finish-hero ${session.status === 'finished_exceptions' ? 's-warn' : 's-ok'}`}>
              <span className="fh-icon"><Icon name={session.status === 'finished_exceptions' ? 'warn' : 'check'} /></span>
              <div>
                <h2>{session.status === 'finished_exceptions' ? 'Finished with exceptions' : areaName ? `${areaName} restocked` : 'Restock complete'}</h2>
                <p>Finished at {timeOf(session.finishedAt)}{session.completedBy ? <> &middot; Completed by <b className="fh-by">{session.completedBy}</b></> : session.people.length ? <> &middot; {session.people.join(', ')}</> : null}</p>
                {session.exceptionReason ? <p className="fh-reason"><Icon name="warn" />{session.exceptionReason}</p> : null}
              </div>
            </div>
            {prepOn ? <section className="prep done-view"><PrepSummary handover={handover} title="Morning prep handover" />
              <p className="meta">{handover ? 'Saved for the morning team on the Kitchen screen.' : 'No handover was given.'}</p></section> : null}
            {session.note ? (
              <section className="note-sent"><h3><Icon name="list" />Comments{emailed ? ' sent to managers' : ''}</h3><p>{session.note}</p></section>
            ) : null}
            {report}
          </>
        ) : (
          <>
            <h2 className="finish-title">{areaName ? `Finish ${areaName}` : 'Finish restock'}</h2>
            {/* Straight to what matters: anything still to do, then shortages, then comments. */}
            {ex.length === 0 ? null : (
              <section className="ready s-warn"><h2><Icon name="warn" />Still to do</h2>
                <ul className="exlist compact">{ex.map((e) => kitchen && e.kind === 'collect' ? (
                  // Kitchen: say exactly what's left on Collect, with a button straight there.
                  <li key={e.text} className="ex-collect" id="ex-collect"><span><b>{plural(leftToCollect.length, 'item')} left to check in Collect</b>
                    <small>{namesList(leftToCollect.map((l) => l.productName))}</small></span>
                    <button className="btn primary" onClick={() => goTo(e)}>Review collection<Icon name="next" /></button></li>
                ) : (
                  <li key={e.text}><span><b>{e.text}</b>{e.detail ? <small>{e.detail}</small> : null}</span>
                    <button className="linkbtn" onClick={() => goTo(e)}>Go there<Icon name="next" /></button></li>
                ))}</ul>
                <p className="meta"><b>Handing over?</b> Just leave it: everything&rsquo;s saved and the restock stays open for the next person.</p>
              </section>
            )}

            {exOpen && ex.length ? (
              <section className="expanel" id="expanel">
                <h3>Finish with exceptions?</h3>
                <p>The restock will close and managers will see {ex.length > 1 ? 'these' : 'this'} as outstanding:</p>
                <ul className="exlist compact">{ex.map((e) => <li key={e.text}><span><b>{e.text}</b></span></li>)}</ul>
                <b>Reason</b>
                <div className="chips">{EXCEPTION_REASONS.map((r) => <button key={r} className={`chip ${exReason === r ? 'on' : ''}`} onClick={() => setExReason(r)}>{r}</button>)}</div>
                <div className="row-actions">
                  <button className="btn" onClick={() => { setExOpen(false); setExReason(null); }}>Cancel</button>
                  <button className="btn caution big" disabled={!exReason} onClick={() => { void finish(exReason); setExOpen(false); }}><Icon name="warn" />Confirm finish with exceptions</button>
                </div>
              </section>
            ) : null}

            {report}
            {lastNightList}

            {/* Kitchen: drawers still waiting for their refill (not a shortage). */}
            <PendingRefills list={pendingRefills(session.kind, placements, recorded, items)}
              onRefilled={(p) => void setItems(session.id, [{ placementId: p.placementId, fields: { refillStatus: 'refilled' } }], who)} />
            {prepOn ? <MorningPrepReview ctx={ctx} /> : null}

            {/* Always shown (also when there are no shortages): who is signing this restock off. */}
            <section className="note-box by-box">
              <label htmlFor="completed-by"><b>Completed by</b></label>
              <input id="completed-by" type="text" maxLength={40} autoComplete="name" value={doneBy} onChange={(e) => editDoneBy(e.target.value)} placeholder="Your name" />
            </section>
            {saveError ? <p className="err" role="alert">{saveError}</p> : null}

            <section className="note-box">
              <label htmlFor="finish-note"><b>Comments for managers</b> <span className="muted">(optional)</span></label>
              <textarea id="finish-note" rows={2} maxLength={1000} value={note} onChange={(e) => editNote(e.target.value)} placeholder="Anything managers should know?" />
            </section>

            <details className="sum-details">
              <summary><Icon name="list" />Show full summary</summary>
              {details}
            </details>
          </>
        )}
      </main>

      {finished ? (
        <Dock icon={sync.pending ? 'sync' : 'check'}
          title={sync.pending ? (sync.connection === 'offline' ? 'Finished on this device' : 'Uploading…') : 'Finished and saved'}
          sub={sync.pending
            ? (sync.connection === 'offline' ? `${plural(sync.pending, 'change')} will upload when there’s a connection. Nothing will be lost.` : 'Sending to the server now.')
            : 'Managers can see this restock.'}>
          <button className="btn" onClick={() => void reopenSession(session.id, who)}>Reopen</button>
          <button className="btn primary big" onClick={ctx.done}><Icon name={areaName ? 'back' : 'home'} />{ctx.doneLabel}</button>
        </Dock>
      ) : (
        <Dock icon={ex.length ? 'warn' : 'check'} title={ex.length ? `${plural(ex.length, 'thing')} still to do` : ''}>
          {ex.length ? <button className="btn caution big" onClick={() => { setExOpen(true); window.setTimeout(() => document.getElementById('expanel')?.scrollIntoView({ block: 'start' }), 50); }}><span className="lg">Finish with exceptions&hellip;</span><span className="sm">With exceptions&hellip;</span></button> : null}
          <button className="btn good big" disabled={ex.length > 0} onClick={() => void finish(finishReason(null))}><Icon name="check" />{areaName ? 'Finish' : 'Finish restock'}</button>
        </Dock>
      )}
    </>
  );
}

/**
 * What managers will act on, as compact rows: confirmed storeroom shortages (out of stock /
 * running low), then collection that couldn't be finished (not a shortage). Nothing at all
 * when everything was collected.
 */
/** What's already on the stock board: short at an earlier restock, not collected in full since (by product name). */
type Board = Map<string, { since: string; last: string }>;

/**
 * Products already short at an earlier restock, from the server (kept on this device for when it's offline).
 * Only while the restock is still open: once finished, this restock's own shortages count too.
 */
function useBoard(departmentId: string, sessionId: string, open: boolean): { board: Board; lastNight: LastNight | null } {
  const key = `vr-board-${departmentId}`;
  const [items, setItems] = useState<{ productName: string; since: string; last: string }[]>([]);
  const [last, setLast] = useState<LastNight | null>(null);
  useEffect(() => {
    // The last copy on this device first (offline), then the server's.
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? '[]');
      if (Array.isArray(saved)) setItems(saved);
      const ln = JSON.parse(localStorage.getItem(`${key}-last`) ?? 'null');
      if (ln && typeof ln.date === 'string' && Array.isArray(ln.items)) setLast(ln);
    } catch { /* none saved */ }
    if (!open) return;
    let off = false;
    fetch(`/api/shortages/board?dept=${departmentId}&session=${sessionId}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (off || !j || !Array.isArray(j.items)) return;
        setItems(j.items);
        setLast(j.lastNight ?? null);
        try { localStorage.setItem(key, JSON.stringify(j.items)); localStorage.setItem(`${key}-last`, JSON.stringify(j.lastNight ?? null)); } catch { /* private mode: fine */ }
      })
      .catch(() => { /* offline: the last copy on this device */ });
    return () => { off = true; };
  }, [departmentId, sessionId, open, key]);
  return { board: new Map(items.map((i) => [i.productName.toLowerCase(), { since: i.since, last: i.last }])), lastNight: last };
}

/** The previous full restock's shortages (from the server). */
type LastNight = { date: string; items: { productName: string; unitPlural: string; short: number; status: 'out' | 'low' | null }[] };

/**
 * Gold Class Bar and Kitchen: items the last completed restock flagged low or out that aren't flagged tonight, as one
 * folded row ("Previous shortages 6"); the whole row opens it. Not part of tonight's count, and staff can finish
 * without opening it. Not being on tonight's list doesn't mean it's back in stock, so each just says what it was.
 * Restocked tonight (every collection line for it collected in full): left off.
 */
function PreviousShortages({ last, outcomes, lines, items }: { last: LastNight | null; outcomes: StockOutcome[]; lines: CollectionLine[]; items: Map<string, ItemState> }) {
  const [open, setOpen] = useState(false);
  const flagged = new Set(outcomes.filter(isShortage).map((o) => o.productName.toLowerCase()));
  // A product on several lines counts as restocked only if all of them are collected in full.
  const lineOf = new Map<string, boolean>();
  for (const l of lines) { const k = l.productName.toLowerCase(); lineOf.set(k, (lineOf.get(k) ?? true) && lineState(l, items) === 'done'); }
  const rows = (last?.items ?? []).filter((i) => !flagged.has(i.productName.toLowerCase()) && !lineOf.get(i.productName.toLowerCase()))
    .sort((a, b) => (a.status === 'out' ? 0 : 1) - (b.status === 'out' ? 0 : 1) || a.productName.localeCompare(b.productName));
  if (!last || !rows.length) return null;
  return (
    <section className={`lastnight prev-short ${open ? 'open' : ''}`}>
      <button type="button" className="ln-h" aria-expanded={open} aria-controls="prev-short-list" onClick={() => setOpen(!open)}>
        <span className="ln-t"><b>Previous shortages</b></span><span className="count">{rows.length}</span>
        <Icon name={open ? 'chevup' : 'chevdown'} />
      </button>
      {open ? (
        <div id="prev-short-list">
          <p className="prev-when">Last restock &middot; {dayLabel(last.date).replace(",", "")}</p>
          {/* Split by colour: Out (red), then Low (amber); older records without a status under Short (grey). */}
          {(['out', 'low', 'short'] as const).map((g) => {
            const grp = rows.filter((r) => (r.status ?? 'short') === g);
            if (!grp.length) return null;
            return (
              <div key={g} className={`prev-grp g-${g}`}>
                <h4>{g === 'out' ? 'Out' : g === 'low' ? 'Low' : 'Short'} <span className="count">{grp.length}</span></h4>
                <ul className="ln-list">{grp.map((r) => (
                  <li key={r.productName} className="ln-row" data-last={r.productName}>
                    <span className={`sr-dot ${g}`} aria-hidden="true" />
                    <span className="ln-txt"><b>{r.productName}</b> <small>&mdash; Previously {g}</small></span>
                  </li>
                ))}</ul>
              </div>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}

/** "Lamb, Raspberries and 3 more": a short list of names that won't run on. */
function namesList(names: string[], max = 3) {
  const u = [...new Set(names)];
  return u.length <= max ? u.join(', ') : `${u.slice(0, max).join(', ')} and ${u.length - max} more`;
}

/**
 * Gold Class Kitchen: tonight's shortages, Out of stock (red) then Low stock (amber), one list each with a count.
 * Two lines a product: its name, then how much is short and whether any is left upstairs. Anything more (short at
 * the last restock too, already on the board, menu items to sell out) sits behind a chevron and opens in place.
 * Collection that couldn't be finished (a reason recorded, not a shortage) follows under Not collected.
 */
function KitchenShortages({ outcomes, board, last, lastLabel, empty, onCorrect }: {
  outcomes: StockOutcome[]; board?: Board; last: LastNight | null; lastLabel?: string; empty?: string;
  /** While open: change a status worked out from the checks (only when none was collected). */
  onCorrect?: (o: StockOutcome, status: NonNullable<ItemState['statusOverride']>) => void;
}) {
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const short = outcomes.filter(isShortage);
  const notCollected = outcomes.filter((o) => o.status === 'not_topped_up' && o.reason);
  if (!short.length && !notCollected.length) return empty ? <p className="sr-none">{empty}</p> : null;
  const q = (o: StockOutcome, n: number) => `${fmt(n)} ${n === 1 ? o.unitSingular : o.unitPlural}`;
  const lastBy = new Map((last?.items ?? []).map((i) => [i.productName.toLowerCase(), i.status]));
  const again = (o: StockOutcome) => (lastBy.has(o.productName.toLowerCase()) ? lastBy.get(o.productName.toLowerCase()) ?? null : undefined);
  // Upstairs: from the checks (Some left / None left, a count) and what was brought up tonight.
  // (A status changed on Finish says it: Out of stock = none left, Still available = some left.)
  const upstairs = (o: StockOutcome) => (o.got > 0 ? 'Some left upstairs'
    : o.upstairs ? (o.status === 'out' ? 'None left upstairs' : o.status === 'low' ? 'Some left upstairs' : 'Upstairs not confirmed')
    : o.onShelf !== null ? (o.onShelf > 0 ? 'Some left upstairs' : 'None left upstairs') : null);
  const CHOICES: [NonNullable<ItemState['statusOverride']>, string][] = [['out', 'Out of stock'], ['low', 'Still available'], ['unconfirmed', 'Not sure']];
  const details = (o: StockOutcome) => {
    const d: ReactNode[] = [];
    const a = again(o), b = board?.get(o.productName.toLowerCase());
    const when = (d: string) => dayLabel(d).replace(',', '');
    if (a !== undefined && last) d.push(<>{a === 'out' ? 'Out' : a === 'low' ? 'Low' : 'Short'} {lastLabel ?? 'last time'} too &middot; {when(last.date)}</>);
    // On the board since the last restock only: the line above already says it.
    if (b && !(a !== undefined && b.since === b.last)) d.push(<>Already on the board &middot; short {b.since === b.last ? 'on' : 'since'} {when(b.since)}</>);
    if (o.flagged) d.push(<>Flagged during the restock</>);
    if (o.status === 'out' && o.affects.length) d.push(<>Set as sold out: <b>{o.affects.join(', ')}</b></>);
    if (o.overridden) d.push(<>Status changed on Finish</>);
    return d;
  };
  const toggle = (k: string) => setOpen((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const row = (o: StockOutcome, kind: string, sub: ReactNode) => {
    const more = kind === 'inc' ? [] : details(o), k = `${kind}:${o.productName}`, isOpen = open.has(k), id = `ks-${kind}-${o.productName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    // Worked out from the checks with none collected: staff can change it (in the opened row).
    const fix = kind !== 'inc' && !!onCorrect && !!o.upstairs && o.got === 0;
    const body = <span className="ks-t"><b>{o.productName}</b><small>{sub}</small></span>;
    return (
      <li key={o.productName} className={`ks-row k-${kind}${isOpen ? ' open' : ''}`} data-outcome={o.productName}>
        {more.length || fix ? (
          <button type="button" className="ks-main" aria-expanded={isOpen} aria-controls={id} onClick={() => toggle(k)}>
            {body}<Icon name={isOpen ? 'chevup' : 'chevdown'} /></button>
        ) : <div className="ks-main">{body}</div>}
        {(more.length || fix) && isOpen ? (
          <div className="ks-more" id={id}>
            {more.length ? <ul>{more.map((m, i) => <li key={i}>{m}</li>)}</ul> : null}
            {fix ? (
              <span className="chips ks-fix" role="group" aria-label={`Status of ${o.productName}`}>
                {CHOICES.map(([v, label]) => (
                  <button type="button" key={v} className={`chip ${o.status === v ? 'on' : ''}`} aria-pressed={o.status === v}
                    onClick={() => { onCorrect!(o, v); setOpen((s) => { const n = new Set(s); n.delete(k); return n; }); }}>{label}</button>
                ))}
              </span>
            ) : null}
          </div>
        ) : null}
      </li>
    );
  };
  const groups: [string, string, StockOutcome[]][] = [
    ['out', 'Out of stock', short.filter((o) => o.status === 'out')],
    ['low', 'Low stock', short.filter((o) => o.status === 'low')],
    ['unc', 'Not sure', short.filter((o) => o.status === 'unconfirmed')],
  ];
  return (
    <section className="kshort" id="sr-short" aria-label="Tonight’s shortages">
      {groups.map(([kind, title, g]) => (g.length ? (
        <div key={kind} className={`ks-group g-${kind}`}>
          <h3>{title} <span className="count">{g.length}</span></h3>
          <ul className="ks-list">{g.map((o) => row(o, kind, <>{q(o, o.short)} short{upstairs(o) ? <> &middot; {upstairs(o)}</> : null}</>))}</ul>
        </div>
      ) : null))}
      {notCollected.length ? (
        <div className="ks-group g-inc">
          <h3>Not collected <span className="count">{notCollected.length}</span></h3>
          <ul className="ks-list">{notCollected.map((o) => row(o, 'inc', <>{q(o, o.short)} not collected &middot; {SHORT_REASONS.find((r) => r[0] === o.reason)?.[1] ?? 'Not collected'}</>))}</ul>
        </div>
      ) : null}
    </section>
  );
}

/** Whether `last` is the trading day before `day`. */
function isDayBefore(last: string, day: string) {
  const y = new Date(`${day}T12:00:00`); y.setDate(y.getDate() - 1);
  return last === y.toISOString().slice(0, 10);
}

/** "Sun 22 Nov" from a trading date. */
const dayLabel = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' });

function StockReport({ outcomes, displayRule = false, onCorrect, board, lastShort, grouped = displayRule, terse = false, empty }: {
  outcomes: StockOutcome[]; displayRule?: boolean;
  /** Shown when nothing is flagged (Gold Class while open: "No shortages flagged tonight"). */
  empty?: string;
  /** Gold Class: what was short at the last full restock (marked "Out last night too" when short again). */
  lastShort?: { label: string; byName: Map<string, 'out' | 'low' | null> };
  /** Grouped under Out of stock / Low stock / Not sure, each with a count. */
  grouped?: boolean;
  /** Gold Class: the group says the status, so each row leaves it out. */
  terse?: boolean;
  /** Already on the stock board (short at an earlier restock): flagged, so only what's new is written up. */
  board?: Board;
  /** Gold Class Bar: change a shortage's status (Out of stock / Still available / Not sure). */
  onCorrect?: (o: StockOutcome, status: NonNullable<ItemState['statusOverride']>) => void;
}) {
  const [changing, setChanging] = useState<string | null>(null);
  const short = outcomes.filter(isShortage);
  const incomplete = outcomes.filter((o) => o.status === 'not_topped_up' && o.reason);
  if (!short.length && !incomplete.length) return empty ? <p className="sr-none">{empty}</p> : displayRule ? <p className="meta">No stock shortages recorded.</p> : null;
  const q = (o: StockOutcome, n: number) => `${fmt(n)} ${n === 1 ? o.unitSingular : o.unitPlural}`;
  const why = (o: StockOutcome) => SHORT_REASONS.find((r) => r[0] === o.reason)?.[1] ?? 'Not collected';
  const CHOICES: [NonNullable<ItemState['statusOverride']>, string][] = [['out', 'Out of stock'], ['low', 'Still available'], ['unconfirmed', 'Not sure']];
  const onBoard = (o: StockOutcome) => board?.get(o.productName.toLowerCase());
  // Short at the last full restock too (undefined: it wasn't).
  const again = (o: StockOutcome) => (lastShort?.byName.has(o.productName.toLowerCase()) ? lastShort.byName.get(o.productName.toLowerCase()) ?? null : undefined);
  const row = (o: StockOutcome, kind: 'out' | 'low' | 'unc' | 'inc') => (
    <li key={o.productName} className={`sr-row k-${kind} ${kind !== 'inc' && onBoard(o) ? 'on-board' : ''}`} data-outcome={o.productName}>
      <span className="sr-dot" aria-hidden="true" />
      <span className="sr-t">
        <b>{o.productName}{o.flagged ? <span className="sr-flag"><Icon name="flag" />Flagged</span> : null}
          {kind !== 'inc' && again(o) !== undefined ? <span className={`sr-again ${again(o) === 'out' ? 'out' : 'low'}`}>{again(o) === 'out' ? 'Out' : again(o) === 'low' ? 'Low' : 'Short'} {lastShort!.label} too</span> : null}</b>
        {o.upstairs ? (
          // Gold Class Bar: from the "None left here" ticks and what was collected downstairs.
          // Gold Class (grouped under Out of stock / Low stock / Not sure): the group says the status, the row just the rest.
          <small>{kind === 'out' ? <>{terse ? null : <>Out of stock &middot; </>}{q(o, o.short)} short</>
            : kind === 'low' ? <>{terse ? null : <>Low stock &middot; </>}{q(o, o.short)} short &middot; Still available {o.availableAt === 'bar' ? 'at the bar' : 'upstairs'}</>
            : <>{terse ? null : <>Top-up incomplete &middot; </>}{q(o, o.short)} short &middot; Upstairs stock not confirmed</>}
            {o.overridden ? <> &middot; Changed</> : null}
            {onCorrect && o.got === 0 ? <button type="button" className="linkbtn sr-change" aria-expanded={changing === o.productName}
              onClick={() => setChanging(changing === o.productName ? null : o.productName)}>{changing === o.productName ? 'Done' : 'Change'}</button> : null}</small>
        ) : (
          <small>{kind === 'out' ? <>{terse ? null : <>Out of stock{o.noneOnDisplay ? null : <> &middot; </>}</>}{o.noneOnDisplay ? <>{terse ? null : ' · '}None on display &middot; </> : null}Short {q(o, o.short)}</>
            // Candy Bar: Low stock with how many short (also when none was collected).
            : kind === 'low' && displayRule ? <>{terse ? null : <>Low stock &middot; </>}Short {q(o, o.short)}{o.got > 0 ? <> &middot; Collected {fmt(o.got)}</> : null}</>
            : kind === 'low' ? <>{terse ? null : <>Running low &middot; </>}Collected {fmt(o.got)} of {q(o, o.needed)}</>
            : <>Collection incomplete &middot; {why(o)} &middot; {q(o, o.short)} not collected</>}</small>
        )}
        {o.sides?.length ? <small className="sr-sides">Still needed on {o.sides.map((s) => `${s.side} · ${fmt(s.short)}`).join(', ')}</small> : null}
        {kind !== 'inc' && onBoard(o) && !(again(o) !== undefined && onBoard(o)!.since === onBoard(o)!.last) ? (
          <small className="sr-board"><Icon name="check" />Already on the board &middot; short {onBoard(o)!.since === onBoard(o)!.last ? 'on' : 'since'} {dayLabel(onBoard(o)!.since)}</small>
        ) : null}
        {kind === 'out' && o.affects.length ? <small className="sr-affects">Set as sold out: <b>{o.affects.join(', ')}</b></small> : null}
        {onCorrect && o.upstairs && changing === o.productName ? (
          <span className="chips sr-fix" role="group" aria-label={`Status of ${o.productName}`}>
            {CHOICES.map(([v, label]) => (
              <button type="button" key={v} className={`chip ${o.status === v ? 'on' : ''}`} aria-pressed={o.status === v}
                onClick={() => { onCorrect(o, v); setChanging(null); }}>{label}</button>
            ))}
          </span>
        ) : null}
      </span>
    </li>
  );
  const kindOf = (o: StockOutcome) => (o.status === 'out' ? 'out' : o.status === 'low' ? 'low' : 'unc');
  const groups = (['out', 'low', 'unc'] as const).map(kind => {
    // Short again since the last restock first, then the rest (as they were).
    const group = short.filter(o => kindOf(o) === kind).sort((a, b) => (again(a) !== undefined ? 0 : 1) - (again(b) !== undefined ? 0 : 1));
    if (!group.length) return null;
    return <div key={kind} className={`sr-group g-${kind}`}><h4>{kind === 'out' ? 'Out of stock' : kind === 'low' ? 'Low stock' : displayRule ? 'Unconfirmed' : 'Not sure'} <span className="count">{group.length}</span></h4>
      <ul>{group.map(o => row(o, kind))}</ul></div>;
  });
  return (
    <>
      {/* Gold Class: just the groups (Out of stock, Low stock), no heading over them. */}
      {terse ? (short.length ? <section className="sreport sr-flat" id="sr-short" aria-label="Tonight’s shortages">{groups}</section> : empty ? <p className="sr-none">{empty}</p> : null) : null}
      {!terse && short.length ? (
        <section className="sreport" aria-labelledby="sr-short"><h3 id="sr-short">Stock shortages <span className="count">{short.length}</span>
          {short.some(onBoard) ? <small className="sr-new">{short.filter((o) => !onBoard(o)).length} new &middot; {short.filter(onBoard).length} already on the board</small> : null}</h3>
          {/* Out of stock first: what the next shift can't serve. */}
          {grouped ? groups : <ul>{short.map((o) => row(o, kindOf(o)))}</ul>}</section>
      ) : null}
      {incomplete.length ? (
        <section className="sreport" aria-labelledby="sr-inc"><h3 id="sr-inc">Collection incomplete <span className="count">{incomplete.length}</span></h3>
          <ul>{incomplete.map((o) => row(o, 'inc'))}</ul></section>
      ) : null}
    </>
  );
}

const fmt = (n: number) => String(round2(n));
