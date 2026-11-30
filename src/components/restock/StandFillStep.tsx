'use client';
// Fill the stand (Candy Bar confection stand): what was collected, side by side. One row per product on each side, the
// same layout as Collect (amount first in a fixed column, photo, name), the amount being what goes on that side.
// Where less was collected than asked for, the first side's amount can be changed (− / +) and the other side gets the
// rest; what a side is still short goes through to Finish.
import { useEffect, useState } from 'react';
import { Icon } from '@/components/Icon';
import { collectionLines, collectPlacements, gotFewerSplitUpdates, isSideLine, lineInfo, lineState, sideShares, type CollectionLine } from '@/lib/restock-logic';
import { round2 } from '@/lib/restock-math';
import { setItems } from '@/lib/client/restock-store';
import type { RestockCtx } from './RestockApp';
import { ProductThumb } from './ProductCard';
import { Dock } from './shared';

type Row = {
  id: string; name: string; qty: number; unit: string; short: number;
  product: RestockCtx['placements'][number];
  /** The first side of a short line: its amount can be changed (the other side gets the rest). */
  adjust?: { line: CollectionLine; lo: number; hi: number; step: number };
};

export function StandFillStep({ ctx }: { ctx: RestockCtx }) {
  const { session, placements, recorded, items, who } = ctx;
  const lines = collectionLines(collectPlacements(session.kind, placements, recorded), items);
  const lineOf = new Map(lines.flatMap((l) => l.parts.map((p) => [p.placementId, l] as const)));
  const shares = new Map(lines.flatMap((line) => sideShares(line, items).map((s) => [s.placementId, s] as const)));
  const groups = new Map<string, Row[]>();
  for (const p of placements) {
    const s = shares.get(p.placementId), line = lineOf.get(p.placementId);
    if (!s || !line) continue;
    const qty = s.collected ?? 0;
    // Short and split between sides: both sides show (even a side getting none), with what each still needs.
    const splitShort = isSideLine(line) && line.parts.length === 2 && lineState(line, items) === 'short';
    if (qty <= 0 && !splitShort) continue;
    const short = splitShort ? round2(Math.max(0, s.requested - qty)) : 0;
    let adjust: Row['adjust'];
    if (splitShort && line.parts[0].placementId === p.placementId) {
      const got = round2(sideShares(line, items).reduce((n, x) => n + (x.collected ?? 0), 0));
      const other = line.parts[1];
      adjust = { line, lo: round2(Math.max(0, got - other.need)), hi: round2(Math.min(line.parts[0].need, got)), step: p.allowDecimal ? 0.5 : 1 };
    }
    const group = p.side ?? 'Water stand';
    groups.set(group, [...(groups.get(group) ?? []), {
      id: p.placementId, name: p.productName, product: p, qty, short, adjust,
      unit: qty === 1 ? p.unitSingular : p.unitPlural,
    }]);
  }

  /** Put `n` on the first side of a short line; the other side gets the rest of what was collected. */
  const setFirst = (row: Row, n: number) => {
    const a = row.adjust!;
    const next = round2(Math.min(a.hi, Math.max(a.lo, n)));
    if (next === row.qty) return;
    const got = round2(sideShares(a.line, items).reduce((s, x) => s + (x.collected ?? 0), 0));
    const info = lineInfo(a.line, items);
    const split = new Map([[a.line.parts[0].placementId, next], [a.line.parts[1].placementId, round2(got - next)]]);
    void setItems(session.id, gotFewerSplitUpdates(a.line, split, info.reason ?? 'insufficient', info.flagged, info.noneOnDisplay), who);
  };

  const key = 'vr-stand-filled-' + session.id;
  const [marks, setMarks] = useState<Record<string, string>>({});
  useEffect(() => {
    try { setMarks(JSON.parse(localStorage.getItem(key) ?? '{}') ?? {}); } catch { setMarks({}); }
  }, [key]);
  function toggle(group: string, signature: string) {
    const next = { ...marks, [group]: marks[group] === signature ? '' : signature };
    setMarks(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* Current visit still works. */ }
  }
  const signatureOf = (list: Row[]) => JSON.stringify(list.map((row) => [row.id, row.qty]));
  const remaining = [...groups].filter(([group, list]) => marks[group] !== signatureOf(list)).length;
  return <>
    <main className="wrap restock-main stand-fill">
      {ctx.header}
      <h2>Fill the stand</h2>
      {!groups.size && <p className="empty">Nothing collected to put out.</p>}
      {[...groups].sort(([a], [b]) => a.localeCompare(b)).map(([group, list]) => {
        const signature = signatureOf(list);
        const filled = marks[group] === signature;
        return <section className="stand-panel" data-filled={filled} key={group} aria-label={group}>
          <header className="stand-heading">
            <h3>{group}</h3>
            <button className="stand-mark" aria-label={filled ? 'Undo ' + group + ' filled' : 'Mark ' + group + ' filled'} aria-pressed={filled} onClick={() => { toggle(group, signature); if (!filled && remaining === 1) ctx.go('finish'); }}>
              {filled ? '✓ Filled · Undo' : remaining === 1 ? 'All done → Finish' : 'Mark filled'}
            </button>
          </header>
          <div className="stand-rows">{list.map((row) => (
            <div key={row.id} className={`line sided fill-line ${row.short ? 'short' : ''}`} data-fill={row.name}>
              <div className="lrow">
                <span className="l-amt l-qty" aria-label={`${round2(row.qty)} ${row.unit} on ${group}`}><b>{round2(row.qty)}</b><small>{row.unit}</small></span>
                <ProductThumb src={row.product.photoPath} name={row.name} credit={row.product.photoCredit} className="l-photo" />
                <div className="l-nm"><b>{row.name}</b>{row.short ? <small className="fill-short">{round2(row.short)} still needed</small> : null}</div>
                {row.adjust ? (
                  <span className="pstep fill-step">
                    <button type="button" onClick={() => setFirst(row, row.qty - row.adjust!.step)} disabled={row.qty <= row.adjust.lo} aria-label={`One less ${row.name} on ${group}`}><Icon name="minus" /></button>
                    <button type="button" onClick={() => setFirst(row, row.qty + row.adjust!.step)} disabled={row.qty >= row.adjust.hi} aria-label={`One more ${row.name} on ${group}`}><Icon name="plus" /></button>
                  </span>
                ) : null}
              </div>
            </div>
          ))}</div>
        </section>;
      })}
      <style>{`
        .stand-panel { margin: 12px 0; border: 1px solid #40527c; border-radius: 16px; background: #172449; color: #fff; }
        .stand-heading { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 12px; background: #22355f; border-radius: 15px 15px 0 0; }
        .stand-heading h3 { margin: 0; font-size: 1.15rem; }
        .stand-mark { min-height: 44px; padding: 0 14px; border: 1px solid #829bcb; border-radius: 10px; background: transparent; color: white; font: inherit; font-weight: 600; cursor: pointer; }
        .stand-panel[data-filled=true] .stand-mark { color: #abf3d2; border-color: #72b69a; }
        .stand-rows { display: flex; flex-direction: column; gap: 6px; padding: 8px; }
      `}</style>
    </main>
    <Dock icon="list" title="">
      <button className="btn primary big" onClick={() => ctx.go('finish')}>Review and finish<Icon name="next" /></button>
    </Dock>
  </>;
}
