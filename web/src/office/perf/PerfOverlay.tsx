// The perf overlay: live render stats (4 Hz) and the benchmark controls and report. DOM, outside the
// canvas. Colors come from the brand tokens (`var(--polly-*)`).
import { useEffect, useState } from "react";
import { useDepartments } from "../departments/departmentStore";
import { towerBuildingAt } from "../departments/interior/towerBuilding";
import { dprStore } from "./dprStore";
import { frameBudget } from "./frameStats";
import { readRenderStats, type RenderStats } from "./renderStats";
import { serializeReport } from "./report";
import { notifyPerf, perfState, usePerfVersion } from "./state";
import "../ui/puffy.css";
import "./perf.css";

const REFRESH_MS = 250;

const mb = (bytes: number) => `${(bytes / 1048576).toFixed(0)} MB`;
const fmtTris = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(0)}k` : `${n}`);

function useLiveStats(): (RenderStats & { dpr: number; budget: number }) | null {
  const [stats, setStats] = useState<(RenderStats & { dpr: number; budget: number }) | null>(null);
  useEffect(() => {
    const id = window.setInterval(() => {
      const s = readRenderStats(perfState.frames, perfState.last, perfState.programs);
      const rate = perfState.refreshRate || s.displayRate;
      setStats({ ...s, dpr: dprStore.get(), budget: frameBudget(rate) });
    }, REFRESH_MS);
    return () => window.clearInterval(id);
  }, []);
  return stats;
}

function Row({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className="perf-row" data-warn={warn ? "" : undefined}>
      <span>{label}</span>
      <b>{value}</b>
    </div>
  );
}

function Report() {
  usePerfVersion();
  const result = perfState.result;
  const [copied, setCopied] = useState(false);
  if (!result) return null;
  const json = serializeReport(result.report);
  const copy = () => {
    void navigator.clipboard?.writeText(json).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  };
  const r = result.report;
  return (
    <div className="perf-report">
      <div className="perf-title">
        Report{result.partial ? " (stopped)" : ""}{r.building ? ` · ${r.building}` : ""} · {r.surface} · {r.displayRate} Hz · {r.window.width}×{r.window.height}@{r.window.dpr}
      </div>
      <table>
        <thead>
          <tr>
            <th>Segment</th>
            <th>fps</th>
            <th>p95</th>
            <th>max</th>
            <th>&gt;50</th>
            <th>calls</th>
            <th>tris</th>
            <th>tex</th>
            <th>prog</th>
          </tr>
        </thead>
        <tbody>
          {r.segments.map((s) => (
            <tr key={s.id}>
              <td>{s.id}</td>
              <td>{s.avgFps.toFixed(0)}</td>
              <td data-warn={s.frameP95 > r.frameBudget ? "" : undefined}>{s.frameP95.toFixed(1)}</td>
              <td data-warn={s.longestFrame > 50 ? "" : undefined}>{s.longestFrame.toFixed(0)}</td>
              <td data-warn={s.longFrames > 0 ? "" : undefined}>{s.longFrames}</td>
              <td>{s.peakDrawCalls}</td>
              <td>{fmtTris(s.peakTriangles)}</td>
              <td>{mb(s.textureMemoryBytes)}</td>
              <td data-warn={s.programsAtEnd > s.programsAtStart ? "" : undefined}>
                {s.programsAtStart}→{s.programsAtEnd}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {r.dprChanges.length > 0 && <div className="perf-note">DPR changes: {r.dprChanges.map((d) => `${d.from}→${d.to}@${d.pathTime.toFixed(1)}s`).join(", ")}</div>}
      <textarea readOnly value={json} rows={5} onFocus={(e) => e.currentTarget.select()} />
      <button type="button" onClick={copy}>
        {copied ? "Copied" : "Copy JSON"}
      </button>
    </div>
  );
}

/** Which building the run goes into: the HQ, or a department's tower that can be walked into. */
function TowerPick() {
  usePerfVersion();
  const { data } = useDepartments();
  const towers = Object.values(data.departments).filter((d) => towerBuildingAt(data, d.plotId) !== null);
  if (towers.length === 0) return null;
  return (
    <label>
      In{" "}
      <select
        value={perfState.tower ?? ""}
        onChange={(e) => {
          perfState.tower = e.target.value || null;
          notifyPerf();
        }}
      >
        <option value="">HQ</option>
        {towers.map((d) => (
          <option key={d.id} value={d.plotId}>
            {d.name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function PerfOverlay() {
  usePerfVersion();
  const s = useLiveStats();
  const [seed, setSeed] = useState(1);
  const running = perfState.run !== null;
  const start = () => {
    perfState.pendingStart = seed;
    notifyPerf();
  };
  return (
    <div className="perf-overlay pf" onKeyDown={(e) => e.stopPropagation()}>
      <div className="perf-title">Performance</div>
      {s && (
        <>
          <Row label="FPS" value={s.fps.toFixed(0)} warn={s.frameP95 > s.budget} />
          <Row label="Frame p95" value={`${s.frameP95.toFixed(1)} ms / ${s.budget}`} warn={s.frameP95 > s.budget} />
          <Row label="Display" value={`${perfState.refreshRate ? `${perfState.refreshRate} Hz` : "…"} · rAF ${s.displayRate.toFixed(0)}`} />
          <Row label="Draw calls" value={`${s.drawCalls}`} warn={s.drawCalls > 150} />
          <Row label="Triangles" value={fmtTris(s.triangles)} warn={s.triangles > 1.5e6} />
          <Row label="Textures" value={`${s.textures} · ${mb(s.textureMemoryBytes)}`} />
          <Row label="Programs" value={`${s.programs}`} />
          <Row label="DPR" value={s.dpr.toFixed(2)} />
        </>
      )}
      <div className="perf-bench">
        {running ? (
          <span>Benchmark running… Esc stops</span>
        ) : (
          <>
            <label>
              Seed <input type="number" value={seed} onChange={(e) => setSeed(Number(e.target.value) || 0)} />
            </label>
            <TowerPick />
            <button type="button" onClick={start}>
              Start benchmark
            </button>
          </>
        )}
      </div>
      {perfState.message && <div className="perf-note" data-warn="">{perfState.message}</div>}
      <Report />
    </div>
  );
}
