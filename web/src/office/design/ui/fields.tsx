// Small inspector controls: number fields (drag the label to scrub, arrows to step, "Mixed" when
// the selection disagrees), text fields, selects, segmented buttons, sections.

import { type ReactNode, useEffect, useRef, useState } from "react";
import { Icon } from "./icons";

/** A number from a field's text: plain numbers and simple sums ("24+8", "100/3"). */
export function parseNumber(text: string): number | null {
  const t = text.trim().replace(/,/g, ".");
  if (!t) return null;
  if (/^-?\d*\.?\d+(e-?\d+)?$/i.test(t)) return parseFloat(t);
  const m = /^(-?\d*\.?\d+)\s*([-+*/])\s*(-?\d*\.?\d+)$/.exec(t);
  if (!m) return null;
  const a = parseFloat(m[1]);
  const b = parseFloat(m[3]);
  const v = m[2] === "+" ? a + b : m[2] === "-" ? a - b : m[2] === "*" ? a * b : b ? a / b : null;
  return v === null || !Number.isFinite(v) ? null : v;
}

const show = (v: number, decimals: number) => String(Math.round(v * 10 ** decimals) / 10 ** decimals);

export function NumberField({
  label,
  value,
  onChange,
  min = -1e6,
  max = 1e6,
  step = 1,
  decimals = 2,
  suffix,
  title,
  disabled,
  wide,
  scrubbable = true,
}: {
  label?: ReactNode;
  value: number | null;
  onChange(v: number): void;
  min?: number;
  max?: number;
  step?: number;
  decimals?: number;
  suffix?: string;
  title?: string;
  disabled?: boolean;
  wide?: boolean;
  /** Drag the label to change the value (off for a relative field, where it would compound). */
  scrubbable?: boolean;
}) {
  const [draft, setDraftState] = useState<string | null>(null);
  // The draft as typed, read by commit: Enter commits and then blurs, and the blur must not
  // commit the same text again (a relative field, such as Scale, would apply it twice).
  const typed = useRef<string | null>(null);
  const setDraft = (v: string | null) => {
    typed.current = v;
    setDraftState(v);
  };
  const scrub = useRef<{ x: number; v: number } | null>(null);
  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  const text = draft ?? (value === null ? "" : show(value, decimals));
  const commit = () => {
    const t = typed.current;
    if (t === null) return;
    const v = parseNumber(t);
    setDraft(null);
    if (v !== null && v !== value) onChange(clamp(v));
  };
  return (
    <label className={`de-num${wide ? " is-wide" : ""}${disabled ? " is-disabled" : ""}`} title={title}>
      {label !== undefined && (
        <span
          className="de-num-label"
          onPointerDown={(e) => {
            if (disabled || value === null || !scrubbable) return;
            e.preventDefault();
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            scrub.current = { x: e.clientX, v: value };
          }}
          onPointerMove={(e) => {
            const s = scrub.current;
            if (!s) return;
            const k = e.shiftKey ? 10 : 1;
            const v = clamp(Math.round((s.v + Math.round((e.clientX - s.x) / 2) * step * k) * 100) / 100);
            if (v !== value) onChange(v);
          }}
          onPointerUp={() => (scrub.current = null)}
        >
          {label}
        </span>
      )}
      <input
        value={text}
        placeholder={value === null ? "Mixed" : undefined}
        disabled={disabled}
        inputMode="decimal"
        spellCheck={false}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            commit();
            (e.target as HTMLInputElement).blur();
          } else if (e.key === "Escape") {
            setDraft(null);
            (e.target as HTMLInputElement).blur();
          } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            const base = parseNumber(text) ?? value ?? 0;
            const v = clamp(Math.round((base + (e.key === "ArrowUp" ? 1 : -1) * step * (e.shiftKey ? 10 : 1)) * 100) / 100);
            setDraft(null);
            onChange(v);
          }
        }}
      />
      {suffix && <span className="de-num-suffix">{suffix}</span>}
    </label>
  );
}

export function TextField({ value, onChange, placeholder, multiline, autoFocus, onEnter }: { value: string; onChange(v: string): void; placeholder?: string; multiline?: boolean; autoFocus?: boolean; onEnter?(): void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft !== value) onChange(draft);
    setDraft(null);
  };
  if (multiline)
    return (
      <textarea
        className="de-input de-textarea"
        value={draft ?? value}
        placeholder={placeholder}
        autoFocus={autoFocus}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        rows={3}
      />
    );
  return (
    <input
      className="de-input"
      value={draft ?? value}
      placeholder={placeholder}
      autoFocus={autoFocus}
      spellCheck={false}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          commit();
          onEnter?.();
          (e.target as HTMLInputElement).blur();
        }
        if (e.key === "Escape") {
          setDraft(null);
          (e.target as HTMLInputElement).blur();
        }
      }}
    />
  );
}

export function Select<T extends string | number>({ value, options, onChange, title, mixed }: { value: T | null; options: { value: T; label: string }[]; onChange(v: T): void; title?: string; mixed?: boolean }) {
  return (
    <span className="de-select" title={title}>
      <select
        value={value === null || mixed ? "__mixed" : String(value)}
        onChange={(e) => {
          const o = options.find((x) => String(x.value) === e.target.value);
          if (o) onChange(o.value);
        }}
      >
        {(value === null || mixed) && (
          <option value="__mixed" disabled>
            Mixed
          </option>
        )}
        {options.map((o) => (
          <option key={String(o.value)} value={String(o.value)}>
            {o.label}
          </option>
        ))}
      </select>
      <Icon name="down" size={12} />
    </span>
  );
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T | null; options: { value: T; icon?: string; label?: string; title: string }[]; onChange(v: T): void }) {
  return (
    <div className="de-seg" role="radiogroup">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} title={o.title} className="de-seg-btn" onClick={() => onChange(o.value)}>
          {o.icon ? <Icon name={o.icon} size={15} /> : o.label}
        </button>
      ))}
    </div>
  );
}

export function IconButton({ icon, title, onClick, active, disabled, size = 16, className }: { icon: string; title: string; onClick?(e: React.MouseEvent): void; active?: boolean; disabled?: boolean; size?: number; className?: string }) {
  return (
    <button type="button" className={`de-iconbtn${className ? ` ${className}` : ""}`} title={title} aria-label={title} aria-pressed={active} disabled={disabled} onClick={onClick}>
      <Icon name={icon} size={size} />
    </button>
  );
}

export function Section({ title, children, action, open: openProp = true }: { title: string; children?: ReactNode; action?: ReactNode; open?: boolean }) {
  return (
    <section className="de-section" data-empty={!openProp || undefined}>
      <header className="de-section-head">
        <h4>{title}</h4>
        {action}
      </header>
      {openProp && children && <div className="de-section-body">{children}</div>}
    </section>
  );
}

/** Closes a popover on an outside pointer down or Esc. */
export function useDismiss(ref: React.RefObject<HTMLElement | null>, onClose: () => void, active = true) {
  useEffect(() => {
    if (!active) return;
    const down = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    const t = setTimeout(() => window.addEventListener("pointerdown", down, true), 0);
    ref.current?.addEventListener("keydown", key);
    const el = ref.current;
    return () => {
      clearTimeout(t);
      window.removeEventListener("pointerdown", down, true);
      el?.removeEventListener("keydown", key);
    };
  }, [ref, onClose, active]);
}
