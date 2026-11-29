'use client';
// "Just looking" (admins): a banner while it's on, and taps on anything but navigation and viewing are ignored
// (with a short note), so opening a restock mid-shift can't change it. Anything new defaults to blocked.
// Admin pages (/admin) are never affected.
import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Icon } from '@/components/Icon';
import { justLooking, onJustLookingChange, onJustLookingNote, setJustLooking } from '@/lib/client/just-looking';

/** Still work while just looking: moving around and looking at things. */
const ALLOW = [
  'a[href]', '.jl-bar', '.jl-toggle', '.topbar .iconbtn:not(.amenu-btn)', '.top .iconbtn:not(.amenu-btn)', '.who',
  '.sheet[aria-label="Your name"]', '.sheet[aria-label="Sync status"]', '.sheet-head .iconbtn',
  // Opening a restock to look at it (one that hasn't started yet isn't created: see RestockApp)
  '.type-full .btn.primary', '.type-quick .actions .btn', '.acard .ac-acts .btn', '.quick-link',
  '.dcard2', '.area-btn', '.stage', '.side-switch button', '.q-sides button', '.pcl-steps button', '.fill-btns button',
  '.pthumb', '.photo-zoom', '[role="region"][aria-label^="Photo of"]', '.ag-photo', '.ag-text', '.l-nm-btn', '.phead.fold', '.psec-h', '.room-h', '.lgrp-h', '.ln-h',
  '.sum-details summary', '.sync-btn', '.dock-2', '.prep-card .pc-head',
].join(', ');
/** Things that change a restock if used. */
const ACT = 'button, input, select, textarea, label, [role="button"], [role="menuitem"], [role="tab"], summary';
/** Greys out what's blocked: the same two lists, as CSS. */
const GREY = `html.just-looking :is(${ACT})${ALLOW.split(', ').map((a) => `:not(${a}):not(${a} *)`).join('')}{opacity:.4;filter:grayscale(1);cursor:not-allowed}`;

export function useJustLooking(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => { setOn(justLooking()); return onJustLookingChange(() => setOn(justLooking())); }, []);
  return on;
}

export function JustLooking() {
  const on = useJustLooking();
  const path = usePathname() ?? '/';
  const active = on && !path.startsWith('/admin');
  const [note, setNote] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const say = (msg: string) => { setNote(msg); window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setNote(null), 2600); };
  useEffect(() => (active ? onJustLookingNote(say) : undefined), [active]);
  useEffect(() => {
    if (!active) return;
    const blocked = (t: EventTarget | null) => {
      const el = t instanceof Element ? t : null;
      if (!el || el.closest(ALLOW)) return false;
      return !!el.closest(ACT);
    };
    const tell = () => say('Just looking is on: nothing was changed');
    const stop = (e: Event) => { if (blocked(e.target)) { e.preventDefault(); e.stopPropagation(); if (e.type === 'click') tell(); } };
    // Typing into an amount: the field doesn't even take focus.
    const focus = (e: FocusEvent) => {
      const el = e.target instanceof HTMLElement ? e.target : null;
      if (el && el.matches('input, textarea, select') && !el.closest(ALLOW)) { el.blur(); tell(); }
    };
    const types = ['click', 'pointerdown', 'mousedown', 'touchstart', 'keydown', 'change', 'input', 'submit'];
    for (const t of types) document.addEventListener(t, stop, { capture: true, passive: false });
    document.addEventListener('focusin', focus, true);
    document.documentElement.classList.add('just-looking');
    return () => {
      for (const t of types) document.removeEventListener(t, stop, { capture: true });
      document.removeEventListener('focusin', focus, true);
      document.documentElement.classList.remove('just-looking');
    };
  }, [active]);
  if (!active) return null;
  return (
    <>
      <style>{GREY}</style>
      <div className="jl-bar" role="status">
        <Icon name="lock" /><span><b>Just looking</b> &middot; <span className="jl-long">nothing you tap changes a restock</span><span className="jl-short">view only</span></span>
        <button type="button" className="btn small" onClick={() => setJustLooking(false)}>Turn off</button>
      </div>
      {note ? <div className="jl-note" role="alert"><Icon name="lock" />{note}</div> : null}
    </>
  );
}

/** For admins: turn Just looking on or off on this device. */
export function JustLookingToggle({ compact = false }: { compact?: boolean }) {
  const on = useJustLooking();
  return (
    compact ? (
      // In a restock's top bar: just the eye, so the bar stays uncluttered.
      <button type="button" className={`iconbtn jl-toggle jl-icon ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => setJustLooking(!on)}
        aria-label={on ? 'Just looking is on: turn off' : 'Just looking (view only)'} title={on ? 'Just looking is on' : 'Just looking (view only)'}>
        <Icon name="eye" /></button>
    ) : (
      <button type="button" className={`btn small jl-toggle ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => setJustLooking(!on)}>
        <Icon name={on ? 'lock' : 'eye'} />{on ? 'Just looking: on' : 'Just looking (view only)'}</button>
    )
  );
}
