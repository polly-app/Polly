// The cards an agent puts in the chat with the `polly-ui` tools: a table, a chart, a choice and a
// form. Show cards are data only; ask cards answer through `POST /approvals/{askId}` (the backend
// sends the answer to the agent as the user's next message).

import { useState } from "react";
import type { Card, FormField } from "../../../agents/types";
import { brand } from "../../../../shared/brand";
import { hubStore, useHub } from "../../hubStore";

type Of<T extends Card["type"]> = Extract<Card, { type: T }>;

function Head({ title, note, label }: { title: string; note: string; label?: string }) {
  return (
    <header className="ac-card-head">
      {label && <span className="ac-card-label">{label}</span>}
      <b>{title}</b>
      {note && <span className="ac-card-note">{note}</span>}
    </header>
  );
}

// --- Table -------------------------------------------------------------------------------------

const ROWS = 12;
type Cell = string | number | boolean | null;

export function TableCard({ card }: { card: Of<"table"> }) {
  const [sort, setSort] = useState<{ col: number; up: boolean } | null>(null);
  const [all, setAll] = useState(false);
  const rows = [...card.rows];
  if (sort) rows.sort((a, b) => compare(a[sort.col], b[sort.col]) * (sort.up ? 1 : -1));
  const shown = all ? rows : rows.slice(0, ROWS);
  const numeric = card.columns.map((_, c) => card.rows.length > 0 && card.rows.every((r) => r[c] === null || typeof r[c] === "number"));
  return (
    <section className="ac-card" data-type="table" aria-label={card.title}>
      <Head title={card.title} note={card.note} />
      <div className="md-table ac-card-table">
        <table>
          <thead>
            <tr>
              {card.columns.map((c, i) => (
                <th key={i} data-num={numeric[i] || undefined} aria-sort={sort?.col === i ? (sort.up ? "ascending" : "descending") : undefined}>
                  <button type="button" tabIndex={-1} onClick={() => setSort(sort?.col === i ? { col: i, up: !sort.up } : { col: i, up: true })}>
                    {c}
                    {sort?.col === i && <span aria-hidden>{sort.up ? " ↑" : " ↓"}</span>}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((r, i) => (
              <tr key={i}>
                {r.map((cell, c) => (
                  <td key={c} data-num={numeric[c] || undefined}>
                    {show(cell)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > ROWS && (
        <div className="ac-fold-row">
          <button type="button" className="ac-fold" tabIndex={-1} onClick={() => setAll(!all)}>
            {all ? "Show less" : `Show all ${rows.length} rows`}
          </button>
        </div>
      )}
    </section>
  );
}

function compare(a: Cell, b: Cell): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), undefined, { numeric: true });
}

const show = (cell: Cell): string => (cell === null ? "" : typeof cell === "boolean" ? (cell ? "Yes" : "No") : typeof cell === "number" ? cell.toLocaleString() : cell);

// --- Chart (the space kit's charts, drawn as React SVG) ----------------------------------------

const COLOURS = [brand.purple, brand.blue, "#14b8a6", "#d97706", brand.lilac, "#6c6979"];

const nice = (max: number): number => {
  if (!(max > 0)) return 1;
  const step = 10 ** Math.floor(Math.log10(max));
  const n = max / step;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * step;
};
const short = (v: number): string => {
  const a = Math.abs(v);
  if (a >= 1e6) return `${+(v / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${+(v / 1e3).toFixed(1)}k`;
  return String(+v.toFixed(2));
};

const W = 560;
const H = 200;
const PAD = { t: 8, r: 12, b: 22, l: 40 };

export function ChartCard({ card }: { card: Of<"chart"> }) {
  const series = card.series.filter((s) => Array.isArray(s.values));
  return (
    <section className="ac-card" data-type="chart" aria-label={card.title}>
      <Head title={card.title} note={card.note} />
      <div className="ac-chart" data-kind={card.chart}>
        {card.chart === "donut" ? <Donut card={card} /> : <Axes card={card} series={series} />}
      </div>
      {card.chart !== "donut" && series.length > 1 && (
        <div className="ac-legend">
          {series.map((s, i) => (
            <span key={i}>
              <i style={{ background: COLOURS[i % COLOURS.length] }} />
              {s.name}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}

function Axes({ card, series }: { card: Of<"chart">; series: Of<"chart">["series"] }) {
  const top = nice(Math.max(0, ...series.flatMap((s) => s.values)));
  const labels = card.labels;
  const inner = { w: W - PAD.l - PAD.r, h: H - PAD.t - PAD.b };
  const y = (v: number) => H - PAD.b - (inner.h * Math.max(0, v)) / top;
  const unit = card.unit;
  const grid = [0, 1, 2, 3, 4].map((i) => {
    const gy = PAD.t + inner.h * (1 - i / 4);
    return (
      <g key={i}>
        <line x1={PAD.l} x2={W - PAD.r} y1={gy} y2={gy} className="ac-chart-grid" />
        <text x={PAD.l - 6} y={gy + 4} textAnchor="end">
          {short((top * i) / 4) + unit}
        </text>
      </g>
    );
  });
  if (card.chart === "line") {
    const step = inner.w / Math.max(1, labels.length - 1);
    const every = Math.ceil(labels.length / Math.max(1, Math.floor(inner.w / 56)));
    return (
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={card.title}>
        {grid}
        {series.map((s, k) => {
          const colour = COLOURS[k % COLOURS.length];
          const points = s.values.map((v, i) => `${PAD.l + step * i},${y(v)}`).join(" ");
          return (
            <g key={k}>
              {s.values.length > 1 && <polygon points={`${PAD.l},${H - PAD.b} ${points} ${PAD.l + step * (s.values.length - 1)},${H - PAD.b}`} fill={colour} fillOpacity={series.length > 1 ? 0.06 : 0.1} />}
              <polyline points={points} fill="none" stroke={colour} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
              {s.values.map((v, i) => (
                <circle key={i} cx={PAD.l + step * i} cy={y(v)} r={3} fill={colour}>
                  <title>{`${labels[i]}: ${short(v)}${unit}`}</title>
                </circle>
              ))}
            </g>
          );
        })}
        {labels.map((l, i) =>
          i % every === 0 ? (
            <text key={i} x={PAD.l + step * i} y={H - 6} textAnchor="middle">
              {l}
            </text>
          ) : null,
        )}
      </svg>
    );
  }
  const band = inner.w / Math.max(1, labels.length);
  const width = band * 0.72;
  const bw = width / Math.max(1, series.length);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={card.title}>
      {grid}
      {labels.map((l, i) => {
        const x0 = PAD.l + band * i + (band - width) / 2;
        return (
          <g key={i}>
            {series.map((s, k) => {
              const v = Math.max(0, s.values[i] ?? 0);
              const bh = (inner.h * v) / top;
              return (
                <rect key={k} x={x0 + k * bw + 1} y={H - PAD.b - bh} width={Math.max(1, bw - 2)} height={bh} rx={3} fill={COLOURS[k % COLOURS.length]}>
                  <title>{`${l}${s.name ? ` · ${s.name}` : ""}: ${short(v)}${unit}`}</title>
                </rect>
              );
            })}
            <text x={PAD.l + band * i + band / 2} y={H - 6} textAnchor="middle">
              {l}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function Donut({ card }: { card: Of<"chart"> }) {
  const values = (card.series[0]?.values ?? []).map((v) => Math.max(0, v));
  const total = values.reduce((a, b) => a + b, 0);
  const size = 180;
  const r = size / 2 - 4;
  const c = size / 2;
  const width = r * 0.34;
  const mid = r - width / 2;
  let a0 = -Math.PI / 2;
  const arcs = values.map((v, i) => {
    if (!total || !v) return null;
    const a1 = a0 + (v / total) * Math.PI * 2;
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const d =
      v === total
        ? `M ${c} ${c - mid} A ${mid} ${mid} 0 1 1 ${c - 0.01} ${c - mid}`
        : `M ${c + mid * Math.cos(a0)} ${c + mid * Math.sin(a0)} A ${mid} ${mid} 0 ${large} 1 ${c + mid * Math.cos(a1)} ${c + mid * Math.sin(a1)}`;
    a0 = a1;
    return <path key={i} d={d} fill="none" strokeWidth={width} stroke={COLOURS[i % COLOURS.length]} />;
  });
  return (
    <div className="ac-donut">
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} role="img" aria-label={card.title}>
        {arcs}
        <text x={c} y={c + 6} textAnchor="middle" className="ac-donut-total">
          {short(total) + card.unit}
        </text>
      </svg>
      <div className="ac-legend is-column">
        {card.labels.map((l, i) => (
          <span key={i}>
            <i style={{ background: COLOURS[i % COLOURS.length] }} />
            {l}
            <b>{values[i] !== undefined ? short(values[i]) + card.unit : ""}</b>
          </span>
        ))}
      </div>
    </div>
  );
}

// --- Asks: a choice and a form -----------------------------------------------------------------

/** True while the backend still waits for the user's answer to this ask. */
function useWaiting(askId: string | undefined): boolean {
  const { data } = useHub();
  return !!askId && data.approvals.some((a) => a.id === askId);
}

async function answer(askId: string, value: unknown): Promise<void> {
  await hubStore.resolve(askId, "answer", JSON.stringify(value));
}

function Answered({ text }: { text: string }) {
  return (
    <p className="ac-card-answer">
      <span className="ac-dim">You answered</span> {text}
    </p>
  );
}

export function ChoiceCard({ card }: { card: Of<"choice"> }) {
  const waiting = useWaiting(card.askId);
  const [picked, setPicked] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const send = (value: string | string[]) => {
    if (!card.askId) return;
    setSending(true);
    setFailed(false);
    answer(card.askId, value).catch(() => {
      setSending(false);
      setFailed(true);
    });
  };
  const given = card.answer;
  return (
    <section className="ac-card" data-type="choice" aria-label={card.title}>
      <Head title={card.title} note={card.note} label="Asks you" />
      {given !== null && given !== undefined ? (
        <Answered text={Array.isArray(given) ? given.join(", ") : given} />
      ) : !waiting ? (
        <p className="ac-card-note">No longer waiting for an answer.</p>
      ) : card.multiple ? (
        <>
          <div className="ac-choice" role="group" aria-label={card.title}>
            {card.options.map((o) => {
              const on = picked.includes(o);
              return (
                <button key={o} type="button" tabIndex={-1} className="ac-choice-opt" aria-pressed={on} disabled={sending} onClick={() => setPicked(on ? picked.filter((p) => p !== o) : [...picked, o])}>
                  <span className="ac-check" aria-hidden data-on={on || undefined} />
                  {o}
                </button>
              );
            })}
          </div>
          <div className="ac-card-actions">
            <button type="button" tabIndex={-1} className="ac-btn is-primary" disabled={picked.length === 0 || sending} onClick={() => send(picked)}>
              Send
            </button>
          </div>
        </>
      ) : (
        <div className="ac-choice" role="group" aria-label={card.title}>
          {card.options.map((o) => (
            <button key={o} type="button" tabIndex={-1} className="ac-choice-opt" disabled={sending} onClick={() => send(o)}>
              {o}
            </button>
          ))}
        </div>
      )}
      {failed && <p className="ac-card-error">That did not go through. Try again.</p>}
    </section>
  );
}

type Values = Record<string, string | number | boolean>;

const startOf = (f: FormField): string | number | boolean => f.default ?? (f.type === "toggle" ? false : f.type === "select" ? (f.options?.[0] ?? "") : "");

export function FormCard({ card }: { card: Of<"form"> }) {
  const waiting = useWaiting(card.askId);
  const [values, setValues] = useState<Values>(() => Object.fromEntries(card.fields.map((f) => [f.label, startOf(f)])));
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const given = card.answer;
  const missing = card.fields.some((f) => f.required && (values[f.label] === "" || values[f.label] === undefined));
  if (given !== null && given !== undefined) {
    return (
      <section className="ac-card" data-type="form" aria-label={card.title}>
        <Head title={card.title} note={card.note} label="Asks you" />
        {typeof given === "string" ? (
          <Answered text={given} />
        ) : (
          <dl className="ac-card-answers">
            {Object.entries(given).map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{typeof v === "boolean" ? (v ? "Yes" : "No") : String(v)}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>
    );
  }
  return (
    <form
      className="ac-card"
      data-type="form"
      aria-label={card.title}
      onSubmit={(e) => {
        e.preventDefault();
        if (!card.askId || missing) return;
        setSending(true);
        setFailed(false);
        answer(card.askId, values).catch(() => {
          setSending(false);
          setFailed(true);
        });
      }}
    >
      <Head title={card.title} note={card.note} label="Asks you" />
      {!waiting ? (
        <p className="ac-card-note">No longer waiting for an answer.</p>
      ) : (
        <>
          <div className="ac-form">
            {card.fields.map((f) => (
              <Field key={f.label} field={f} value={values[f.label]} disabled={sending} onChange={(v) => setValues({ ...values, [f.label]: v })} />
            ))}
          </div>
          <div className="ac-card-actions">
            <button type="submit" tabIndex={-1} className="ac-btn is-primary" disabled={missing || sending}>
              {card.submit || "Send"}
            </button>
          </div>
        </>
      )}
      {failed && <p className="ac-card-error">That did not go through. Try again.</p>}
    </form>
  );
}

function Field({ field, value, disabled, onChange }: { field: FormField; value: string | number | boolean; disabled: boolean; onChange(v: string | number | boolean): void }) {
  const label = (
    <span className="ac-field-label">
      {field.label}
      {field.required && <span className="ac-dim"> (needed)</span>}
    </span>
  );
  if (field.type === "toggle")
    return (
      <label className="ac-field is-toggle">
        <input type="checkbox" checked={value === true} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
        {label}
      </label>
    );
  return (
    <label className="ac-field">
      {label}
      {field.type === "select" ? (
        <select value={String(value)} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
          {(field.options ?? []).map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      ) : field.type === "longtext" ? (
        <textarea rows={3} value={String(value)} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input
          type={field.type === "number" ? "number" : "text"}
          value={String(value)}
          disabled={disabled}
          onChange={(e) => onChange(field.type === "number" ? (e.target.value === "" ? "" : Number(e.target.value)) : e.target.value)}
        />
      )}
    </label>
  );
}
