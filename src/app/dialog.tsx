"use client";

import { type ReactNode, useCallback, useEffect, useId, useRef } from "react";
import { X } from "lucide-react";

const focusable = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
// Dialogs can open on top of each other; only the last one reacts to the keyboard.
const openDialogs: HTMLElement[] = [];

/** Modal window: keeps keyboard focus inside, closes with Escape, and asks before discarding typed data. */
export function Dialog({ title, eyebrow, description, className = "", onClose, children }: {
  title: string; eyebrow?: string; description?: ReactNode; className?: string; onClose: () => void; children: ReactNode;
}) {
  const titleId = useId();
  const panel = useRef<HTMLElement>(null);
  const edited = useRef(false);
  const requestClose = useCallback(() => {
    if (edited.current && !window.confirm("لم تُحفظ البيانات التي أدخلتها. هل تريد الإغلاق؟")) return;
    onClose();
  }, [onClose]);
  const closeRef = useRef(requestClose);
  useEffect(() => { closeRef.current = requestClose; }, [requestClose]);

  useEffect(() => {
    const element = panel.current;
    if (!element) return;
    const opener = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    openDialogs.push(element);
    document.body.style.overflow = "hidden";
    element.focus();

    function onKeyDown(event: KeyboardEvent) {
      if (!element || openDialogs[openDialogs.length - 1] !== element) return;
      if (event.key === "Escape") { event.preventDefault(); closeRef.current(); return; }
      if (event.key !== "Tab") return;
      const items = [...element.querySelectorAll<HTMLElement>(focusable)].filter((item) => item.offsetParent !== null);
      if (!items.length) { event.preventDefault(); return; }
      const first = items[0], last = items[items.length - 1], current = document.activeElement;
      if (event.shiftKey && (current === first || current === element)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (current === last || !element.contains(current))) { event.preventDefault(); first.focus(); }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      openDialogs.splice(openDialogs.indexOf(element), 1);
      document.body.style.overflow = previousOverflow;
      opener?.focus?.();
    };
  }, []);

  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) requestClose(); }}>
    <section ref={panel} tabIndex={-1} className={`record-modal ${className}`} role="dialog" aria-modal="true" aria-labelledby={titleId} dir="rtl"
      onInput={(event) => { event.stopPropagation(); edited.current = true; }}
      onFocus={(event) => { const target = event.target as HTMLElement; if (target instanceof HTMLInputElement && target.type === "number") target.select(); }}>
      <div className="modal-head"><div>{eyebrow && <p className="eyebrow">{eyebrow}</p>}<h2 id={titleId}>{title}</h2>{description && <p className="muted">{description}</p>}</div><button type="button" className="icon-button" onClick={requestClose} aria-label="إغلاق"><X size={19} /></button></div>
      {children}
    </section>
  </div>;
}
