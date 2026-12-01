'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@/components/Icon';
import { cardState, isRequired, needOf, type ItemState, type PlacementView } from '@/lib/restock-logic';
import { formatQty, parseQuantity, round2 } from '@/lib/restock-math';
import { useProductPhotos } from './product-photos';

const fmt = (n: number | null) => (n === null ? '' : String(round2(n)));
const unit = (p: PlacementView, n: number | null) => (n === 1 ? p.unitSingular : p.unitPlural);

/** Enter on a number box moves straight to the next product, so a whole area can be typed in one go. */
function focusNext(from: HTMLInputElement) {
  const all = [...document.querySelectorAll<HTMLInputElement>('input.qty-input:not([readonly])')];
  const next = all[all.indexOf(from) + 1];
  if (next) { next.focus(); next.select(); next.scrollIntoView({ block: 'center', behavior: 'smooth' }); } else from.blur();
}

/**
 * One product as a compact row: name, a one-line status, and the control for
 * its restock method. Blank = not checked yet; 0 = checked, nothing needed.
 * Typing is kept as text until it's a valid number, so a half-typed "2." is never lost.
 */
export function ProductRow({ p, item, onChange, showArea, onRemove, note, suggestedQty, noneLeft = false, by5 = false, quietNeed = false, drawerShort = false, extra }: {
  p: PlacementView; item: ItemState; onChange: (fields: Partial<ItemState>, resolve?: boolean) => void;
  showArea?: boolean; onRemove?: () => void;
  /** Refill FOH: the amount suggested from what was grabbed for front of house (staff can change or remove it). */
  suggestedQty?: number;
  /** A note about this product only (general area notes are shown once at the top). */
  note?: string | null;
  /** Gold Class Bar: offer "None left here" once the item is added to collect. */
  noneLeft?: boolean;
  /** Counted in fives (the Candy Bar confection stand): a "+5" button beside the stepper. */
  by5?: boolean;
  /** No "1 bottle to collect" line under the name (the number in the box says it): Candy Bar's FOH drinks fridge. */
  quietNeed?: boolean;
  /** Kitchen: this product's working drawer was left short ("Need stock"), so its amount is entered here. */
  drawerShort?: boolean;
  /** Another control beside Add (e.g. Zucchini Wedges' "Needs portioning"). */
  extra?: React.ReactNode;
}) {
  const photos = useProductPhotos();
  const st = cardState(p, item);
  // Refilled from stock elsewhere: from an upstairs cupboard (the sugar), or from another area here (the malt powder).
  const refillTask = p.method === 'routine' && (!!p.pickupAreaId || !!p.remindAreaId);
  const need = needOf(p, item);
  const field: 'currentQty' | 'requestedQty' = p.method === 'par' ? 'currentQty' : 'requestedQty';
  const value = item[field];
  const [text, setText] = useState(fmt(value));
  const [err, setErr] = useState('');
  const [noteOpen, setNoteOpen] = useState(false);
  const focused = useRef(false);
  useEffect(() => { if (!focused.current) setText(fmt(value)); }, [value]);
  // Gold Class Bar: "Some left" / "None left", shown straight away when tapped (the saved value catches up a moment later).
  const [tick, setTick] = useState<'some' | 'none' | null | undefined>(undefined);
  useEffect(() => setTick(undefined), [item.leftHere, item.noneLeftHere]);
  const said = tick !== undefined ? tick : item.leftHere ?? (item.noneLeftHere ? 'none' : null);

  // A top-up typed in here (not a suggested amount): "Some left" is chosen for it, until staff say otherwise.
  // Kept when the amount changes; cleared with the amount (it's only shown with one).
  const withTick = (v: number | null): Partial<ItemState> => {
    if (field !== 'requestedQty' || !noneLeft || p.prepTaskId) return { [field]: v };
    if (!v) return item.leftHere || item.noneLeftHere ? { [field]: v, leftHere: null, noneLeftHere: false } : { [field]: v };
    const first = !value && suggestedQty === undefined && !item.leftHere && !item.noneLeftHere;
    return first ? { [field]: v, leftHere: 'some', noneLeftHere: false } : { [field]: v };
  };
  const choose = (v: 'some' | 'none') => { setTick(v); onChange({ leftHere: v, noneLeftHere: v === 'none' }); };
  // Quick taps on + / − count from the last amount set, not the one on screen (it's saved a moment later).
  const last = useRef(value);
  useEffect(() => { last.current = value; }, [value]);
  const commit = (v: number | null) => { last.current = v; setErr(''); setText(fmt(v)); onChange(withTick(v)); };
  const onType = (raw: string) => {
    setText(raw);
    const r = parseQuantity(raw, { allowDecimal: p.allowDecimal, unitPlural: p.unitPlural });
    if (!r.ok) { setErr(r.message); return; }
    setErr('');
    if (r.value !== value) onChange(withTick(r.value));
  };
  const step = p.allowDecimal ? 0.5 : 1;
  // From blank, + gives 1 and − gives 0 (a quick way to say "none" / "empty").
  const bump = (dir: 1 | -1) => commit(Math.max(0, round2((last.current ?? 0) + dir * step)));
  const plus5 = by5 && !p.prepTaskId
    ? <button type="button" className="p5" onClick={() => commit(round2((last.current ?? 0) + 5))} aria-label={`Five more ${p.productName}`}>+5</button>
    : null;
  // "Staff enter" products start as a single "+ Add". Once added, − steps down to 0 ("none needed"),
  // and − at 0 clears it back to untouched (blank = not entered, which is different from 0).
  const progressive = p.method === 'manual';
  const atZero = progressive && value === 0;
  // A suggested amount taken down to 0 is "removed"; the button beside it brings the suggestion back.
  const sug = suggestedQty !== undefined && suggestedQty > 0 ? suggestedQty : null;
  const c = item.conflict;
  // Exception-based products ("staff enter", routine tasks): a blank row is simply fine,
  // so it isn't shown as a job to do. Only target-level counts are required.
  const optional = !isRequired(p);
  const quiet = optional && st === 'none';

  // One line that says where this product stands, in words as well as colour.
  const target = p.method === 'par' && p.par !== null ? `Target ${round2(p.par)}` : null;
  let status: React.ReactNode;
  if (c) status = <><Icon name="warn" />Two different {p.method === 'routine' ? 'answers' : 'counts'}: choose below</>;
  else if (st === 'none') status = p.method === 'par' ? <>Not checked &middot; {target ?? 'no target set'}</> : <span className="sr-only">Not entered</span>;
  // Made or portioned in morning prep (e.g. cut carrot): it goes to the morning team, not the collection list.
  // Made in morning prep: needed or not (no amount); it goes on the next morning's prep list.
  else if (progressive && p.prepTaskId) status = (need ?? 0) > 0 ? <><Icon name="clock" /><b>Needs prep</b>{' '}<span>&middot; on tomorrow&rsquo;s prep list</span></> : <span className="sr-only">Not needed</span>;
  // Counted in fives (the confection stand): the number in the box says it all, so no "1 packet to collect" line.
  else if (progressive && (need ?? 0) > 0 && (by5 || quietNeed)) status = <span className="sr-only">{formatQty(need!, p.unitSingular, p.unitPlural)} to collect</span>;
  else if (progressive && (need ?? 0) > 0) status = <><b>{formatQty(need!, p.unitSingular, p.unitPlural)}</b><span>to collect</span></>;
  else if (progressive && sug) status = <><Icon name="check" />Removed: none needed</>;
  else if (progressive) status = <><Icon name="check" />None needed</>;
  // A container refilled from an upstairs spot (e.g. sugar, Flake): its instructions are on the Refill FOH list.
  else if (p.method === 'routine' && refillTask && p.remindAreaId) status = item.routineChoice === 'needed' ? <><Icon name="clock" />Refill at the {p.remindAreaName}</> : <><Icon name="check" />Not needed</>;
  else if (p.method === 'routine' && refillTask) status = item.routineChoice === 'needed' ? <><Icon name="up" />To grab upstairs</> : <><Icon name="check" />Not needed</>;
  else if (p.method === 'routine') status = item.routineChoice === 'needed' ? <><Icon name="up" />On the list</> : <><Icon name="check" />Not needed</>;
  else if ((need ?? 0) > 0) status = <>{target ? `${target} · ` : ''}<Icon name="up" /><b>{formatQty(need!, p.unitSingular, p.unitPlural)}</b><span className="lg">&nbsp;to collect</span></>;
  else status = <>{target ? `${target} · ` : ''}<Icon name="check" />{p.method === 'manual' ? 'None needed' : 'At target'}</>;

  const stepper = (
    <div className="pstep">
      {atZero && sug
        ? <button type="button" className="pclear" onClick={() => commit(null)} aria-label={`Back to the suggested ${round2(sug)} ${p.productName}`}><Icon name="reset" /></button>
        : atZero
        ? <button type="button" className="pclear" onClick={() => commit(null)} aria-label={`Clear ${p.productName}`}><Icon name="x" /></button>
        : <button type="button" onClick={() => bump(-1)} aria-label={`One less ${p.productName}`}><Icon name="minus" /></button>}
      <input className="qty-input" id={`q-${p.placementId}`} type="text" inputMode={p.allowDecimal ? 'decimal' : 'numeric'} enterKeyHint="next"
        value={text} placeholder="–" autoComplete="off" aria-describedby={`s-${p.placementId}`}
        aria-label={p.method === 'par' ? `${p.productName}: how many on the shelf` : `${p.productName}: how many needed`}
        onFocus={(e) => { focused.current = true; e.target.select(); }} onBlur={() => { focused.current = false; setText(fmt(value)); setErr(''); }}
        onChange={(e) => onType(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); focusNext(e.currentTarget); } }} />
      <button type="button" onClick={() => bump(1)} aria-label={`One more ${p.productName}`}><Icon name="plus" /></button>
      {plus5}
    </div>
  );

  let controls: React.ReactNode = null;
  if (c) controls = null;
  else if (p.method === 'manual' && p.prepTaskId) {
    // One tap: Needs prep (on tomorrow's prep list), tap again to undo. Never an amount.
    const on = (need ?? 0) > 0;
    controls = (
      <button type="button" className={`padd padd-prep ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => onChange({ requestedQty: on ? null : 1 })}
        aria-label={on ? `${p.productName}: needs prep (tap to undo)` : `Add prep: ${p.productName}`}>
        <Icon name={on ? 'check' : 'clock'} />{on ? 'Needs prep' : 'Add prep'}</button>
    );
  } else if (p.method === 'manual') {
    // Untouched: one compact Add. Leaving it alone already means nothing is needed.
    controls = value === null && !err
      // Made in morning prep (e.g. portioned sauces, cut veg for the Harvest Hommus): "Add prep", so it's never
      // mistaken for stock to grab.
      ? <button type="button" className={`padd ${p.prepTaskId ? 'padd-prep' : ''}`} onClick={() => commit(1)}
          aria-label={p.prepTaskId ? `Add prep: ${p.productName}` : `Add ${p.productName}`}><Icon name={p.prepTaskId ? 'clock' : 'plus'} />{p.prepTaskId ? 'Add prep' : 'Add'}</button>
      : stepper;
    if (plus5 && value === null && !err) controls = <div className="padd5">{controls}{plus5}</div>;
  } else if (p.method === 'par') {
    const full = value !== null && p.par !== null && value >= p.par;
    controls = <>
      <button type="button" className={`pquick ${full ? 'on' : ''}`} aria-pressed={full} disabled={p.par === null} onClick={() => commit(full ? null : p.par)}>Full</button>
      <div className="pcount"><span className="plabel" aria-hidden="true">On shelf</span>{stepper}</div>
    </>;
  } else {
    controls = (
      // One toggle: tap if the task is needed tonight; left alone it isn't.
      <div className="pseg" role="group" aria-label={refillTask ? `${p.productName}: needs refill?` : `${p.productName}: needed tonight?`}>
        <button type="button" className={item.routineChoice === 'needed' ? 'on warn' : ''} aria-pressed={item.routineChoice === 'needed'}
          onClick={() => onChange({ routineChoice: item.routineChoice === 'needed' ? null : 'needed' })}><Icon name={item.routineChoice === 'needed' ? 'check' : 'plus'} />{refillTask ? 'Needs refill' : 'Needed'}</button>
      </div>
    );
  }

  let clash: React.ReactNode = null;
  if (c) {
    const show = (v: number | string | null) => v === null ? 'blank'
      : typeof v === 'number' ? `${round2(v)} ${unit(p, v)}` : v === 'needed' ? 'Needed' : 'Not needed';
    const when = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }).toLowerCase() : '');
    clash = (
      <div className="conflict" role="alert">
        <p><b>{c.theirsBy ?? 'Someone'}</b>: {show(c.theirs)}{c.theirsAt ? ` at ${when(c.theirsAt)}` : ''} &middot; <b>{c.mineBy ?? 'Someone else'}</b>: {show(c.mine)}{c.mineAt ? ` at ${when(c.mineAt)}` : ''}</p>
        <p className="meta">Neither was thrown away. Check {p.areaName} and choose the right one.</p>
        <div className="opts">
          {[c.theirs, c.mine].filter((v, i, a) => a.indexOf(v) === i).map((v) => (
            <button key={String(v)} className="btn" onClick={() => onChange({ [c.field]: v } as Partial<ItemState>, true)}>Use {show(v)}</button>
          ))}
          <button className="btn" onClick={() => { onChange({ [c.field]: null } as Partial<ItemState>, true); window.setTimeout(() => document.getElementById(`q-${p.placementId}`)?.focus(), 50); }}>Recount</button>
        </div>
      </div>
    );
  }

  const routineText = p.method === 'routine' && !refillTask ? (p.instructions || 'Routine task') : null;
  // Gold Class Bar: added to collect, so say if this spot is empty (off by default; an open bottle still in use is stock).
  const showNone = noneLeft && progressive && !c && (need ?? 0) > 0 && !p.prepTaskId;
  return (
    <article className={`prow card s-${st} m-${p.method} ${quiet ? 'quiet' : ''} ${sug ? 'suggested' : ''} ${drawerShort ? 'drawer-short' : ''} ${by5 ? 'by5' : ''}`} data-placement={p.placementId}>
      {/* A fixed photo slot, so adding a photo never moves anything (none at all where photos are off: Kitchen). */}
      {!photos ? null : p.photoPath ? <ProductThumb src={p.photoPath} name={p.productName} credit={p.photoCredit} className="pphoto" />
        : <span className="pphoto ph" aria-hidden="true"><Icon name="box" /></span>}
      <div className="pt">
        <h3>{p.productName}</h3>
        {drawerShort ? <span className="dshort-tag">Drawer short</span> : null}
        {quiet && !showArea ? <p className="ps" id={`s-${p.placementId}`}>{status}</p>
          : <p className="ps" id={`s-${p.placementId}`}>{showArea ? <span className="parea">{p.areaName}{quiet ? '' : ' · '}</span> : null}{status}</p>}
        {showNone ? (
          // What's left at this spot: an open bottle or jar with usable stock is Some left.
          <span className="pleft" role="radiogroup" aria-label={`${p.productName}: what's left here`}>
            {(['some', 'none'] as const).map((v) => (
              <button key={v} type="button" role="radio" aria-checked={said === v} className={`pleft-b ${v} ${said === v ? 'on' : ''}`} onClick={() => choose(v)}>
                {said === v ? <Icon name="check" /> : null}{v === 'some' ? 'Some left' : 'None left'}</button>
            ))}
          </span>
        ) : null}
        {routineText ? <p className="pnote task"><Icon name="task" />{routineText}</p> : null}
        {note ? <button type="button" className={`pnote ${noteOpen ? 'open' : ''}`} onClick={() => setNoteOpen(!noteOpen)} aria-expanded={noteOpen}><Icon name="info" /><span>{note}</span></button> : null}
        {onRemove ? <button type="button" className="linkbtn premove" onClick={onRemove}>Remove from list</button> : null}
      </div>
      <div className={`pc ${extra ? 'pc-extra' : ''}`}>{controls}{extra}</div>
      {err ? <p className="err pwide" role="alert">{err}</p> : null}
      {clash ? <div className="pwide">{clash}</div> : null}
    </article>
  );
}

/** A compact, non-modal preview. Outside controls remain usable on the first tap. */
export function PhotoZoom({ src, title, onClose, credit, anchor }: { src: string; title: string; onClose: () => void; credit?: string | null; anchor?: HTMLElement | null }) {
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; }, [onClose]);
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el) return;
    const trigger = anchor ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
    const rect = trigger && trigger !== document.body ? trigger.getBoundingClientRect() : null;
    const margin = 8;
    const below = rect ? rect.bottom + margin : (window.innerHeight - el.offsetHeight) / 2;
    const top = rect && below + el.offsetHeight > window.innerHeight - margin ? rect.top - el.offsetHeight - margin : below;
    el.style.top = Math.max(margin, Math.min(top, window.innerHeight - el.offsetHeight - margin)) + 'px';
    el.style.left = Math.max(margin, Math.min(rect?.left ?? (window.innerWidth - el.offsetWidth) / 2, window.innerWidth - el.offsetWidth - margin)) + 'px';
    const dismiss = () => close.current();
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !el.contains(event.target) && !anchor?.contains(event.target)) dismiss();
    };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') dismiss(); };
    const scroll = (event: Event) => { if (!(event.target instanceof Node && el.contains(event.target))) dismiss(); };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', key);
    window.addEventListener('scroll', scroll, true);
    window.addEventListener('resize', dismiss);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', key);
      window.removeEventListener('scroll', scroll, true);
      window.removeEventListener('resize', dismiss);
    };
  }, [anchor]);
  return createPortal(
    <div ref={panel} role="region" aria-label={`Photo of ${title}`} onClick={(e) => e.stopPropagation()}
      style={{ position: 'fixed', zIndex: 1000, boxSizing: 'border-box', width: 'min(220px, calc(100vw - 16px))', maxHeight: 'calc(100dvh - 16px)', overflow: 'auto', padding: 8, borderRadius: 14, background: '#fff', color: '#182036', boxShadow: '0 4px 24px #0006' }}>
      <button type="button" aria-label={`Close photo of ${title}`} onClick={() => { anchor?.focus({ preventScroll: true }); onClose(); }}
        style={{ display: 'block', width: '100%', padding: 0, border: 0, background: 'white', color: 'inherit', cursor: 'pointer' }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={title} style={{ width: '100%', height: 'min(170px, 30dvh)', display: 'block', objectFit: 'contain' }} />
        <span aria-hidden="true" style={{ position: 'absolute', right: 6, top: 6, borderRadius: 20, padding: '2px 8px', background: '#eef0f4', fontSize: 20 }}>×</span>
      </button>
      <b style={{ display: 'block', marginTop: 4 }}>{title}</b>
      {credit ? <small style={{ display: 'block' }}>{credit}</small> : null}
    </div>, document.body,
  );
}

export function ProductThumb({ src, name, className = '', credit }: { src: string | null | undefined; name: string; className?: string; credit?: string | null }) {
  const [zoom, setZoom] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const photos = useProductPhotos();
  if (!src || !photos) return null;
  return (
    <>
      <button ref={trigger} type="button" aria-expanded={zoom} className={`pthumb ${className}`} onClick={(e) => { e.stopPropagation(); setZoom(!zoom); }} aria-label={`Show photo of ${name}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt="" loading="lazy" decoding="async" />
      </button>
      {zoom ? <PhotoZoom anchor={trigger.current} src={src} title={name} credit={credit} onClose={() => setZoom(false)} /> : null}
    </>
  );
}

/**
 * One of each (e.g. a bottle per spot on the Gold Class Bar's back shelves): the product as a chip. Tap = needs 1
 * (it goes on the list), tap again = not needed. A small photo when there is one.
 */
export function OneEachChip({ p, item, onChange, noneLeft = false }: {
  p: PlacementView; item: ItemState; onChange: (fields: Partial<ItemState>) => void;
  /** Gold Class Bar: a tapped bottle counts as "some left" (still on the shelf), like a typed amount. */
  noneLeft?: boolean;
}) {
  const on = (item.requestedQty ?? 0) > 0;
  // Quick taps: from the last tap, not the saved state (it can lag a tap behind).
  const last = useRef(on);
  useEffect(() => { last.current = on; }, [on]);
  const tap = () => {
    const next = !last.current; last.current = next;
    onChange(next ? { requestedQty: 1, ...(noneLeft && !item.leftHere && !item.noneLeftHere ? { leftHere: 'some' as const, noneLeftHere: false } : {}) }
      : { requestedQty: null, ...(noneLeft ? { leftHere: null, noneLeftHere: false } : {}) });
  };
  return (
    <button type="button" className={`one-chip ${on ? 'on' : ''}`} aria-pressed={on} data-product={p.productName} id={`q-${p.placementId}`}
      aria-label={`${p.productName}: ${on ? 'needs 1 (tap to undo)' : 'tap if it needs 1'}`} onClick={tap}>
      {p.photoPath ? (
        <span className="one-ph" aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={p.photoPath} alt="" loading="lazy" />
        </span>
      ) : null}
      <span className="one-n">{p.productName}</span>
      <span className="one-i" aria-hidden="true">{on ? <><Icon name="check" />1</> : null}</span>
    </button>
  );
}
