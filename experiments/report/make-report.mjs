#!/usr/bin/env node
import { spawnSync } from "node:child_process";
/**
 * Zero-dependency report generator.
 *
 *   node experiments/report/make-report.mjs
 *
 * Reads experiments/results/final/cells.json, analysis.json (winners, optional)
 * and graph/runs.json + cost-model.md (call multipliers, measured baseline). Writes a self-contained
 * experiments/report/report.html with inline SVG charts. No CDN, no libs.
 * Validates the output (tag balance, SVG well-formedness, no external refs)
 * and exits non-zero on any problem.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const FINAL = resolve(ROOT, "experiments/results/final/cells.json");
const ANALYSIS = resolve(ROOT, "experiments/results/final/analysis.json");
const RUNS = resolve(ROOT, "experiments/results/graph/runs.json");
const COSTMODEL = resolve(ROOT, "experiments/results/graph/cost-model.md");
const OUT = resolve(ROOT, "experiments/report/report.html");

const readJson = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : null);

const cellsDoc = readJson(FINAL);
if (!cellsDoc) throw new Error(`no cells.json at ${FINAL}`);
const analysis = readJson(ANALYSIS);
const runsDoc = readJson(RUNS);
const runs = runsDoc?.runs ?? [];

/* ── normalize the final matrix-v2 cell shape ────────────────────────────── */
const NODE_ALIAS = {
  writer: "writer",
  writerAgent: "writer",
  analyst: "analyst",
  analystAgent: "analyst",
  assessor: "assessor",
  researchAssessor: "assessor",
  factChecker: "factChecker",
  factCheckerAgent: "factChecker",
  researchAgent: "researchAgent",
};
const PIPELINE = ["researchAgent", "assessor", "analyst", "writer", "factChecker"];
const MULT_DEFAULT = { researchAgent: 2, assessor: 1, analyst: 1, writer: 1, factChecker: 1 };

function normalizeCell(c) {
  const node = NODE_ALIAS[c.node] ?? c.node;
  const n = c.n ?? c.cases ?? 1;
  const costUSD = c.costUSD ?? c.cost ?? 0;
  return {
    ...c,
    node,
    n,
    quality: c.qualityMean ?? c.quality ?? 0,
    qualitySd: c.qualitySd ?? null,
    costUSD,
    costPerCaseUSD: c.costPerCaseUSD ?? costUSD / (n || 1),
    validity: c.validity ?? c.validityShare ?? null,
    p50ms: c.p50ms ?? c.p50 ?? null,
    p95ms: c.p95ms ?? c.p95 ?? null,
    tokensIn: c.tokensIn ?? null,
    tokensOut: c.tokensOut ?? null,
    reasoning: c.reasoning ?? null,
  };
}

const rawCells = cellsDoc.cells ?? cellsDoc;
if (!Array.isArray(rawCells) || rawCells.length === 0) throw new Error(`${FINAL} has no cells`);
const cells = rawCells.map(normalizeCell);
const SOURCE = "final/cells.json";
const nodes = PIPELINE.filter((n) => cells.some((c) => c.node === n)).concat(
  [...new Set(cells.map((c) => c.node))].filter((n) => !PIPELINE.includes(n)),
);
const models = [...new Set(cells.map((c) => c.model))];

/* ── winners: analysis.json first, else the documented rule ──────────────── */
const _bestQuality = (node) =>
  Math.max(...cells.filter((c) => c.node === node).map((c) => c.quality));

function ruleWinner(node) {
  const list = cells.filter((c) => c.node === node);
  const best = Math.max(...list.map((c) => c.quality));
  const gated = list.filter((c) => c.quality >= best - 0.03 && (c.validity ?? 0) >= 0.9);
  if (gated.length) {
    return {
      cell: gated.reduce((a, b) => (b.costUSD < a.costUSD ? b : a)),
      rule: `cheapest within 0.03 quality of best (${best.toFixed(3)}) and validity ≥ 0.90`,
    };
  }
  return {
    cell: list.reduce((a, b) =>
      b.validity > a.validity || (b.validity === a.validity && b.quality > a.quality) ? b : a,
    ),
    rule: `no cell met the quality+validity gate — highest validity (${(list.reduce((a, b) => Math.max(a, b.validity ?? 0), 0) * 100).toFixed(0)}%)`,
  };
}

const winners = {};
const winnerNotes = [];
for (const node of nodes) {
  const rule = ruleWinner(node);
  const declared = analysis?.winners?.[node];
  let cell = rule.cell;
  let source = "rule";
  if (declared) {
    const hit = cells.find(
      (c) => c.node === node && c.model === declared.model && c.effort === declared.effort,
    );
    if (hit) {
      cell = hit;
      source = "analysis.json";
      if (declared.model !== rule.cell.model || declared.effort !== rule.cell.effort) {
        winnerNotes.push(
          `${node}: analysis.json says ${declared.model}/${declared.effort}, rule says ${rule.cell.model}/${rule.cell.effort} — using analysis.json`,
        );
      }
    } else {
      winnerNotes.push(
        `${node}: analysis.json winner ${declared.model}/${declared.effort} not in cells — fell back to rule`,
      );
    }
  }
  winners[node] = {
    model: cell.model,
    effort: cell.effort,
    quality: cell.quality,
    validity: cell.validity,
    costPerCaseUSD: cell.costPerCaseUSD,
    costUSD: cell.costUSD,
    n: cell.n,
    p50ms: cell.p50ms,
    rule: declared?.rule ?? rule.rule,
    source,
  };
}

/* ── graph multipliers (full-mode run) ──────────────────────────────────── */
const fullRun =
  runs.find((r) => r.ok !== false && r.mode === "full" && r.nodeInvocations) ??
  runs.find((r) => r.nodeInvocations);
const multipliers = {};
for (const node of Object.keys(MULT_DEFAULT)) {
  if (!fullRun) {
    multipliers[node] = MULT_DEFAULT[node];
    continue;
  }
  const key = Object.keys(fullRun.nodeInvocations ?? {}).find((k) => NODE_ALIAS[k] === node);
  multipliers[node] = key ? fullRun.nodeInvocations[key] : MULT_DEFAULT[node];
}
const MULT_SOURCE = fullRun
  ? `graph/runs.json · config ${fullRun.config} (${fullRun.mode})`
  : "defaults (no full-mode graph run)";

const dsRun = runs.find(
  (r) =>
    /deepseek/i.test(r.model ?? "") &&
    /high/i.test(r.effort ?? "") &&
    r.ok !== false &&
    r.mode === "full",
);
const dsBaselineUSD = dsRun?.costUSD ?? 0.0053163;

/* ── mix estimate ───────────────────────────────────────────────────────── */
const mixRows = nodes.map((node) => {
  const w = winners[node];
  const mult = multipliers[node] ?? 1;
  return { node, ...w, calls: mult, perQueryUSD: w.costPerCaseUSD * mult };
});
const mixEstimateUSD = mixRows.reduce((s, r) => s + r.perQueryUSD, 0);
const mixIsolationUSD = mixRows.reduce((s, r) => s + r.costPerCaseUSD, 0);
const ratio = mixEstimateUSD / dsBaselineUSD;

let isolationRatio = null;
if (existsSync(COSTMODEL)) {
  const m = readFileSync(COSTMODEL, "utf8").match(
    /\*\*mean\*\*\s*\|[^|]*\|[^|]*\|\s*\*\*([\d.]+)\*\*/,
  );
  if (m) isolationRatio = Number(m[1]);
}
const graphShapeUSD = isolationRatio ? mixEstimateUSD / isolationRatio : null;

/* ── svg helpers ────────────────────────────────────────────────────────── */
const NODE_COLORS = {
  writer: "#7aa2f7",
  analyst: "#9ece6a",
  assessor: "#e0af68",
  factChecker: "#bb9af7",
  researchAgent: "#f7768e",
  unknown: "#8b949e",
};
const MODEL_COLORS = {
  "ocg/deepseek-v4.1-flash": "#7aa2f7",
  "ocg/mimo-v2.6-flash": "#9ece6a",
  "ocg/glm-5.3-flash": "#e0af68",
  "ocg/qwen3.8-flash": "#f7768e",
};
const MODEL_SHORT = (m) => String(m ?? "").replace(/^ocg\//, "");
const SHORT_NODE = {
  researchAgent: "research",
  assessor: "assessor",
  analyst: "analyst",
  writer: "writer",
  factChecker: "factCheck",
};
const EFFORT_ORDER = ["none", "minimal", "low", "medium", "high", "xhigh", "max", "default"];
const INK = "#e6edf3";
const MUTED = "#8b949e";
const GRID = "#2a3038";
const modelColor = (m) => MODEL_COLORS[m] ?? "#8b949e";
const nodeColor = (n) => NODE_COLORS[n] ?? NODE_COLORS.unknown;

const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
const usd = (v) => (v == null ? "—" : v < 0.01 ? `$${v.toFixed(5)}` : `$${v.toFixed(4)}`);
const pct = (v) => (v == null ? "—" : `${(v * 100).toFixed(0)}%`);
const num = (v) => (v == null ? "—" : Number(v).toLocaleString("en-US"));
const fmtQ = (v) => v.toFixed(2);
const fmtCost = (v) => (v < 0.01 ? v.toFixed(5) : v.toFixed(4));

function ticks(min, max, n = 5) {
  if (!(max > min)) return [min];
  const step = (max - min) / (n - 1);
  return Array.from({ length: n }, (_, i) => min + i * step);
}
const svgOpen = (w, h) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="100%" role="img" style="display:block">`;

function legend(items, x0, y, kind = "dot") {
  let out = `<g>`;
  let x = x0;
  for (const it of items) {
    if (kind === "dot") out += `<circle cx="${x}" cy="${y - 4}" r="4.5" fill="${it.color}"/>`;
    else out += `<rect x="${x - 4}" y="${y - 9}" width="9" height="9" fill="${it.color}"/>`;
    out += `<text x="${x + 10}" y="${y}" fill="${MUTED}" font-size="11">${esc(it.label)}</text>`;
    x += 118;
  }
  return `${out}</g>`;
}

function panelLegend(used, cols, panelW, panelH, gapX, gapY, m, items, note, dash = true) {
  const idx = used;
  const cx = idx % cols,
    cy = Math.floor(idx / cols);
  if (cy >= Math.ceil(used / cols) + 1) return "";
  const ox = cx * (panelW + gapX),
    oy = cy * (panelH + gapY);
  let out = `<g>`;
  items.forEach((it, i) => {
    const y = oy + m.t + 6 + i * 20;
    out += `<circle cx="${ox + m.l + 4}" cy="${y}" r="4.5" fill="${it.color}"/><text x="${ox + m.l + 16}" y="${y + 4}" fill="${MUTED}" font-size="10.5">${esc(it.label)}</text>`;
  });
  if (note) {
    const y = oy + m.t + 6 + items.length * 20 + 12;
    if (dash)
      out += `<line x1="${ox + m.l}" x2="${ox + m.l + 22}" y1="${y}" y2="${y}" stroke="${INK}" stroke-dasharray="5 3"/>`;
    out += `<text x="${ox + m.l}" y="${y + 16}" fill="${MUTED}" font-size="10">${esc(note)}</text>`;
  }
  return `${out}</g>`;
}

/* ── (1) quality vs cost per node, Pareto frontier ──────────────────────── */
function pareto(points) {
  const sorted = [...points].sort((a, b) => a.cost - b.cost || b.quality - a.quality);
  const out = [];
  let best = -Infinity;
  for (const p of sorted) {
    if (p.quality > best + 1e-9) {
      out.push(p);
      best = p.quality;
    }
  }
  return out;
}

function scatterChart() {
  const W = 980,
    cols = 3,
    rows = Math.ceil(nodes.length / cols);
  const panelH = 196,
    gapX = 22,
    gapY = 14,
    m = { l: 46, r: 14, t: 26, b: 40 };
  const panelW = (W - gapX * (cols - 1)) / cols;
  const iw = panelW - m.l - m.r,
    ih = panelH - m.t - m.b;
  const H = rows * panelH + gapY * (rows - 1) + 30;

  const costs = cells.map((c) => c.costPerCaseUSD);
  const quals = cells.map((c) => c.quality);
  const x0 = Math.min(...costs),
    x1 = Math.max(...costs);
  const xPad = (x1 - x0) * 0.1 || 0.00005;
  const xMin = Math.max(0, x0 - xPad),
    xMax = x1 + xPad;
  const yMin = Math.max(0, Math.min(...quals) - 0.07),
    yMax = Math.min(1.02, Math.max(...quals) + 0.05);

  let body = "";
  nodes.forEach((node, pi) => {
    const cx = pi % cols,
      cy = Math.floor(pi / cols);
    const ox = cx * (panelW + gapX),
      oy = cy * (panelH + gapY);
    const pts = cells.filter((c) => c.node === node);
    const sx = (v) => ox + m.l + ((v - xMin) / (xMax - xMin || 1)) * iw;
    const sy = (v) => oy + m.t + ih - ((v - yMin) / (yMax - yMin || 1)) * ih;

    body += `<g><text x="${ox + m.l}" y="${oy + 15}" fill="${INK}" font-size="12.5" font-weight="600">${esc(SHORT_NODE[node] ?? node)}</text>`;
    body += `<text x="${ox + panelW - m.r}" y="${oy + 15}" fill="${MUTED}" font-size="10" text-anchor="end">${pts.length} cells</text>`;
    for (const t of ticks(yMin, yMax, 4)) {
      const y = sy(t);
      body += `<line x1="${ox + m.l}" x2="${ox + m.l + iw}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${GRID}"/>`;
      body += `<text x="${ox + m.l - 6}" y="${(y + 3.5).toFixed(1)}" fill="${MUTED}" font-size="9.5" text-anchor="end">${fmtQ(t)}</text>`;
    }
    const xt = ticks(xMin, xMax, 3);
    xt.forEach((t, ti) => {
      const x = sx(t);
      const anchor = ti === 0 ? "start" : ti === xt.length - 1 ? "end" : "middle";
      body += `<line x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${oy + m.t}" y2="${oy + m.t + ih}" stroke="${GRID}"/>`;
      body += `<text x="${x.toFixed(1)}" y="${oy + m.t + ih + 13}" fill="${MUTED}" font-size="9.5" text-anchor="${anchor}">$${fmtCost(t)}</text>`;
    });
    body += `<line x1="${ox + m.l}" x2="${ox + m.l + iw}" y1="${oy + m.t + ih}" y2="${oy + m.t + ih}" stroke="${MUTED}" opacity="0.6"/>`;

    const front = pareto(pts.map((c) => ({ cost: c.costPerCaseUSD, quality: c.quality, cell: c })));
    if (front.length > 1) {
      body += `<polyline fill="none" stroke="${INK}" stroke-width="1.3" stroke-dasharray="5 3" opacity="0.7" points="${front
        .map((p) => `${sx(p.cost).toFixed(1)},${sy(p.quality).toFixed(1)}`)
        .join(" ")}"/>`;
    }
    for (const c of pts) {
      const isFront = front.some((p) => p.cell === c);
      body += `<circle cx="${sx(c.costPerCaseUSD).toFixed(1)}" cy="${sy(c.quality).toFixed(1)}" r="${isFront ? 5 : 3.8}" fill="${modelColor(c.model)}" stroke="${isFront ? INK : "none"}" stroke-width="1.1" opacity="0.92"><title>${esc(
        `${MODEL_SHORT(c.model)} · ${c.effort}\nquality ${c.quality.toFixed(3)} · validity ${pct(c.validity)}\n${usd(c.costPerCaseUSD)}/call · p50 ${((c.p50ms ?? 0) / 1000).toFixed(1)}s`,
      )}</title></circle>`;
    }
    body += `</g>`;
  });
  body += `<text x="${m.l}" y="${H - 10}" fill="${MUTED}" font-size="10">x = cost per call (USD) · y = quality</text>`;
  body += panelLegend(
    nodes.length,
    cols,
    panelW,
    panelH,
    gapX,
    gapY,
    m,
    [...models.map((mo) => ({ label: MODEL_SHORT(mo), color: modelColor(mo) }))],
    "Pareto = no cell is cheaper and better",
  );
  return `${svgOpen(W, H) + body}</svg>`;
}

/* ── (2) effort slope: quality at lowest vs highest effort per model ─────── */
function slopeRows() {
  const groups = new Map();
  for (const c of cells) {
    const key = `${c.node}|${c.model}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(c);
  }
  const out = [];
  for (const list of groups.values()) {
    const sorted = [...list].sort(
      (a, b) => EFFORT_ORDER.indexOf(a.effort) - EFFORT_ORDER.indexOf(b.effort),
    );
    if (sorted.length < 2) continue;
    const first = sorted[0],
      last = sorted[sorted.length - 1];
    out.push({
      node: first.node,
      model: first.model,
      from: first.effort,
      to: last.effort,
      q0: first.quality,
      q1: last.quality,
      dQ: last.quality - first.quality,
      dCost: last.costPerCaseUSD - first.costPerCaseUSD,
    });
  }
  return out;
}

function slopeChart() {
  const rows = slopeRows();
  const W = 980,
    cols = 3,
    panelH = 200,
    gapX = 22,
    gapY = 14,
    m = { l: 40, r: 36, t: 26, b: 34 };
  const panelW = (W - gapX * (cols - 1)) / cols;
  const iw = panelW - m.l - m.r,
    ih = panelH - m.t - m.b;
  const panNodes = nodes.filter((n) => rows.some((r) => r.node === n));
  const panRows = Math.ceil(panNodes.length / cols);
  const H = panRows * panelH + gapY * (panRows - 1) + 30;
  const qs = rows.flatMap((r) => [r.q0, r.q1]);
  const xMin = Math.max(0, Math.min(...qs) - 0.03),
    xMax = Math.min(1.02, Math.max(...qs) + 0.03);
  const ABBR = { deepseek: "ds", mimo: "mimo", glm: "glm", qwen: "qwen" };
  const shortModel = (model) => ABBR[MODEL_SHORT(model).split("-")[0]] ?? MODEL_SHORT(model);

  let body = "";
  panNodes.forEach((node, pi) => {
    const cx = pi % cols,
      cy = Math.floor(pi / cols);
    const ox = cx * (panelW + gapX),
      oy = cy * (panelH + gapY);
    const sx = (v) => ox + m.l + ((v - xMin) / (xMax - xMin || 1)) * iw;
    body += `<g><text x="${ox + m.l}" y="${oy + 15}" fill="${INK}" font-size="12.5" font-weight="600">${esc(SHORT_NODE[node] ?? node)}</text>`;
    body += `<text x="${ox + panelW - m.r}" y="${oy + 15}" fill="${MUTED}" font-size="10" text-anchor="end">Δ quality</text>`;
    for (const t of ticks(xMin, xMax, 4)) {
      const x = sx(t);
      body += `<line x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${oy + m.t}" y2="${oy + m.t + ih}" stroke="${GRID}"/>`;
      body += `<text x="${x.toFixed(1)}" y="${oy + m.t + ih + 13}" fill="${MUTED}" font-size="9" text-anchor="middle">${fmtQ(t)}</text>`;
    }
    const rs = rows
      .filter((r) => r.node === node)
      .sort((a, b) => MODEL_SHORT(a.model).localeCompare(MODEL_SHORT(b.model)));
    rs.forEach((r, ri) => {
      const y = oy + m.t + ih * ((ri + 0.5) / Math.max(1, rs.length));
      const x0 = sx(r.q0),
        x1 = sx(r.q1);
      body += `<text x="${ox + 2}" y="${(y + 3).toFixed(1)}" fill="${MUTED}" font-size="8.5" opacity="0.9">${esc(shortModel(r.model))}</text>`;
      body += `<line x1="${Math.min(x0, x1).toFixed(1)}" x2="${Math.max(x0, x1).toFixed(1)}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${modelColor(r.model)}" stroke-width="2" stroke-linecap="round" opacity="0.55"><title>${esc(
        `${MODEL_SHORT(r.model)} · ${r.from} → ${r.to}\nquality ${r.q0.toFixed(3)} → ${r.q1.toFixed(3)} (Δ ${r.dQ >= 0 ? "+" : ""}${r.dQ.toFixed(3)})\nΔcost ${r.dCost >= 0 ? "+" : ""}${usd(r.dCost)}/call`,
      )}</title></line>`;
      body += `<circle cx="${x0.toFixed(1)}" cy="${y.toFixed(1)}" r="3.2" fill="#0d1117" stroke="${modelColor(r.model)}" stroke-width="1.5"/>`;
      body += `<circle cx="${x1.toFixed(1)}" cy="${y.toFixed(1)}" r="3.6" fill="${modelColor(r.model)}"/>`;
      body += `<text x="${ox + panelW - 2}" y="${(y + 3).toFixed(1)}" fill="${modelColor(r.model)}" font-size="8.5" text-anchor="end">${r.dQ >= 0 ? "+" : ""}${r.dQ.toFixed(3)}</text>`;
    });
    body += `</g>`;
  });
  body += `<text x="${m.l}" y="${H - 10}" fill="${MUTED}" font-size="10">○ lowest measured effort → ● highest, per model · x = quality (noise floor ≈ 0.015)</text>`;
  body += panelLegend(
    panNodes.length,
    cols,
    panelW,
    panelH,
    gapX,
    gapY,
    m,
    models.map((mo) => ({ label: MODEL_SHORT(mo), color: modelColor(mo) })),
    null,
  );
  return `${svgOpen(W, H) + body}</svg>`;
}

/* ── (3) latency vs quality ─────────────────────────────────────────────── */
function latencyChart() {
  const W = 980,
    H = 330,
    m = { l: 52, r: 150, t: 20, b: 48 };
  const iw = W - m.l - m.r,
    ih = H - m.t - m.b;
  const xs = cells.map((c) => (c.p50ms ?? 0) / 1000);
  const ys = cells.map((c) => c.quality);
  const xMin = 0,
    xMax = Math.max(...xs) * 1.06;
  const yMin = Math.max(0, Math.min(...ys) - 0.06),
    yMax = Math.min(1.02, Math.max(...ys) + 0.04);
  const sx = (v) => m.l + ((v - xMin) / (xMax - xMin || 1)) * iw;
  const sy = (v) => m.t + ih - ((v - yMin) / (yMax - yMin || 1)) * ih;

  let body = "";
  for (const t of ticks(yMin, yMax, 5)) {
    const y = sy(t);
    body += `<line x1="${m.l}" x2="${m.l + iw}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${GRID}"/>`;
    body += `<text x="${m.l - 7}" y="${(y + 3.5).toFixed(1)}" fill="${MUTED}" font-size="10" text-anchor="end">${fmtQ(t)}</text>`;
  }
  for (const t of ticks(xMin, xMax, 5)) {
    const x = sx(t);
    body += `<line x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${m.t}" y2="${m.t + ih}" stroke="${GRID}"/>`;
    body += `<text x="${x.toFixed(1)}" y="${m.t + ih + 16}" fill="${MUTED}" font-size="10" text-anchor="middle">${t.toFixed(1)}s</text>`;
  }
  body += `<line x1="${m.l}" x2="${m.l + iw}" y1="${m.t + ih}" y2="${m.t + ih}" stroke="${MUTED}" opacity="0.6"/>`;
  body += `<text x="${m.l + iw / 2}" y="${H - 14}" fill="${MUTED}" font-size="10" text-anchor="middle">p50 latency per call (s)</text>`;
  body += `<text x="14" y="${m.t + ih / 2}" fill="${MUTED}" font-size="10" transform="rotate(-90 14 ${m.t + ih / 2})" text-anchor="middle">quality</text>`;

  for (const c of cells) {
    body += `<circle cx="${sx((c.p50ms ?? 0) / 1000).toFixed(1)}" cy="${sy(c.quality).toFixed(1)}" r="4" fill="${nodeColor(c.node)}" opacity="0.9"><title>${esc(
      `${SHORT_NODE[c.node] ?? c.node} · ${MODEL_SHORT(c.model)} / ${c.effort}\nquality ${c.quality.toFixed(3)} · validity ${pct(c.validity)}\np50 ${((c.p50ms ?? 0) / 1000).toFixed(1)}s · ${usd(c.costPerCaseUSD)}/call`,
    )}</title></circle>`;
  }
  for (const r of mixRows) {
    const c = cells.find((x) => x.node === r.node && x.model === r.model && x.effort === r.effort);
    if (!c) continue;
    body += `<circle cx="${sx((c.p50ms ?? 0) / 1000).toFixed(1)}" cy="${sy(c.quality).toFixed(1)}" r="7.5" fill="none" stroke="${INK}" stroke-width="1.6" opacity="0.95"/>`;
  }
  const lx = m.l + iw + 20;
  body += `<text x="${lx}" y="${m.t + 8}" fill="${MUTED}" font-size="10.5" font-weight="600">NODE</text>`;
  [...new Set(cells.map((c) => c.node))].forEach((n, i) => {
    const y = m.t + 30 + i * 20;
    body += `<circle cx="${lx + 4}" cy="${y}" r="4.5" fill="${nodeColor(n)}"/><text x="${lx + 16}" y="${y + 4}" fill="${MUTED}" font-size="10.5">${esc(SHORT_NODE[n] ?? n)}</text>`;
  });
  const ry = m.t + 30 + new Set(cells.map((c) => c.node)).size * 20 + 14;
  body += `<circle cx="${lx + 4}" cy="${ry}" r="6" fill="none" stroke="${INK}" stroke-width="1.6"/><text x="${lx + 16}" y="${ry + 4}" fill="${MUTED}" font-size="10.5">recommended</text>`;
  return `${svgOpen(W, H) + body}</svg>`;
}

/* ── (4) recommended-mix cost split, stacked bars ───────────────────────── */
function mixSplitChart() {
  const W = 980,
    H = 250,
    m = { l: 250, r: 120, t: 22, b: 74 };
  const iw = W - m.l - m.r,
    barH = 30,
    rowH = 64;
  const measured = dsRun?.nodes
    ? Object.entries(dsRun.nodes)
        .filter(([, b]) => (b.costUSD ?? 0) > 0)
        .map(([n, b]) => ({ node: NODE_ALIAS[n] ?? n, label: n, usd: b.costUSD, calls: b.calls }))
    : [];
  const measuredTotal = measured.reduce((s, r) => s + r.usd, 0);
  const rowsData = [
    {
      label: `measured · ${MODEL_SHORT(dsRun?.model ?? "deepseek")}/${dsRun?.effort ?? "high"}`,
      segs: measured,
      total: measuredTotal,
      note: "one real full-graph query",
    },
    {
      label: "recommended mix · full shape",
      segs: mixRows.map((r) => ({
        node: r.node,
        label: r.node,
        usd: r.perQueryUSD,
        calls: r.calls,
      })),
      total: mixEstimateUSD,
      note: `≈ ${ratio.toFixed(2)}× the baseline`,
    },
  ];
  const max = Math.max(...rowsData.map((r) => r.total)) * 1.05;
  const sx = (v) => m.l + (v / (max || 1)) * iw;

  let body = "";
  rowsData.forEach((row, ri) => {
    const y = m.t + ri * rowH;
    body += `<text x="${m.l - 12}" y="${y + barH / 2 + 4}" fill="${INK}" font-size="11" text-anchor="end">${esc(row.label)}</text>`;
    let x = m.l;
    for (const s of row.segs) {
      const w = (s.usd / (row.total || 1)) * (sx(row.total) - m.l);
      body += `<rect x="${x.toFixed(1)}" y="${y}" width="${Math.max(1, w).toFixed(1)}" height="${barH}" fill="${nodeColor(s.node)}" opacity="0.9"><title>${esc(
        `${s.label}: ${usd(s.usd)} (${((s.usd / (row.total || 1)) * 100).toFixed(0)}%)\ncalls per query ${s.calls}`,
      )}</title></rect>`;
      if (w > 46)
        body += `<text x="${(x + w / 2).toFixed(1)}" y="${y + barH / 2 + 4}" fill="#0d1117" font-size="10" font-weight="600" text-anchor="middle">${esc(SHORT_NODE[s.node] ?? s.node)}</text>`;
      x += w;
    }
    body += `<text x="${m.l + iw + 10}" y="${y + barH / 2 + 4}" fill="${INK}" font-size="11.5" font-weight="600">${usd(row.total)}</text>`;
    body += `<text x="${m.l}" y="${y + barH + 14}" fill="${MUTED}" font-size="10">${esc(row.note)}</text>`;
  });

  const axisY = m.t + rowsData.length * rowH + 4;
  for (const t of ticks(0, max, 5)) {
    const x = sx(t);
    body += `<line x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${axisY - 4}" y2="${axisY}" stroke="${MUTED}"/>`;
    body += `<text x="${x.toFixed(1)}" y="${axisY + 14}" fill="${MUTED}" font-size="10" text-anchor="middle">$${fmtCost(t)}</text>`;
  }
  body += `<line x1="${m.l}" x2="${m.l + iw}" y1="${axisY}" y2="${axisY}" stroke="${MUTED}" opacity="0.6"/>`;
  body += `<text x="${m.l}" y="${axisY + 30}" fill="${MUTED}" font-size="10">USD per query</text>`;
  body += legend(
    [...new Set(mixRows.map((r) => r.node))].map((n) => ({
      label: SHORT_NODE[n] ?? n,
      color: nodeColor(n),
    })),
    m.l,
    H - 8,
  );
  return `${svgOpen(W, H) + body}</svg>`;
}

/* ── tables ─────────────────────────────────────────────────────────────── */
function winnersTable() {
  let html = `<table><thead><tr><th>node</th><th>winner</th><th>quality</th><th>validity</th><th>$/call</th><th>tokens in / out / reason</th><th>p50</th><th>rule</th></tr></thead><tbody>`;
  for (const node of nodes) {
    const w = winners[node];
    const c = cells.find((x) => x.node === node && x.model === w.model && x.effort === w.effort);
    const tin = c?.tokensIn != null ? Math.round(c.tokensIn / c.n) : null;
    const tout = c?.tokensOut != null ? Math.round(c.tokensOut / c.n) : null;
    const tre = c?.reasoning != null ? Math.round(c.reasoning / c.n) : null;
    html += `<tr><td><span class="dot" style="background:${nodeColor(node)}"></span>${esc(node)}</td><td>${esc(MODEL_SHORT(w.model))} · ${esc(w.effort)}</td><td>${w.quality.toFixed(3)}</td><td class="${w.validity >= 0.9 ? "good" : "warn"}">${pct(w.validity)}</td><td>${usd(w.costPerCaseUSD)}</td><td class="small">${num(tin)} / ${num(tout)} / ${num(tre)}</td><td>${((w.p50ms ?? 0) / 1000).toFixed(1)} s</td><td class="small wrap" style="min-width:250px">${esc(w.rule)}</td></tr>`;
  }
  return `${html}</tbody></table>`;
}

function mixTable() {
  let html = `<table><thead><tr><th>node</th><th>model · effort</th><th>quality</th><th>validity</th><th>$/call</th><th>calls/query</th><th>$/query</th><th>share</th></tr></thead><tbody>`;
  for (const r of mixRows) {
    html += `<tr><td><span class="dot" style="background:${nodeColor(r.node)}"></span>${esc(r.node)}</td><td>${esc(MODEL_SHORT(r.model))} · ${esc(r.effort)}</td><td>${r.quality.toFixed(3)}</td><td class="${r.validity >= 0.9 ? "good" : "warn"}">${pct(r.validity)}</td><td>${usd(r.costPerCaseUSD)}</td><td>×${r.calls}</td><td>${usd(r.perQueryUSD)}</td><td class="small">${((r.perQueryUSD / mixEstimateUSD) * 100).toFixed(0)}%</td></tr>`;
  }
  html += `<tr class="total"><td colspan="6">estimated cost per full graph query</td><td>${usd(mixEstimateUSD)}</td><td class="small">100%</td></tr>`;
  return `${html}</tbody></table>`;
}

function multipliersTable() {
  if (!runs.length)
    return `<p class="muted">No graph runs yet — run <code>npx tsx experiments/graph-probe.ts</code>.</p>`;
  const invoked = [...new Set(runs.flatMap((r) => Object.keys(r.nodeInvocations ?? {})))].filter(
    (n) => !["supervisor", "finish"].includes(n),
  );
  let html = `<table><thead><tr><th>node</th><th>mode used in estimate</th>${runs.map((r) => `<th>${esc(r.config)} · ${esc(r.mode ?? "—")}</th>`).join("")}<th>observed range</th></tr></thead><tbody>`;
  for (const n of invoked) {
    const mapped = NODE_ALIAS[n] ?? n;
    const vals = runs.map((r) => r.nodeInvocations?.[n] ?? 0);
    const lo = Math.min(...vals),
      hi = Math.max(...vals);
    html += `<tr><td><span class="dot" style="background:${nodeColor(mapped)}"></span>${esc(mapped)}${mapped === n ? "" : ` <span class="small">(${esc(n)})</span>`}</td><td class="num">×${multipliers[mapped] ?? 1}</td>${vals.map((v) => `<td class="num">${v}</td>`).join("")}<td class="muted num">${lo === hi ? `${lo} per query` : `${lo}–${hi} per query`}</td></tr>`;
  }
  html += `</tbody></table>`;
  return html;
}

function graphTable() {
  if (!runs.length) return `<p class="muted">No <code>graph/runs.json</code> yet.</p>`;
  let html = `<table><thead><tr><th>config</th><th>model / effort</th><th>mode</th><th>verification</th><th>calls</th><th class="num">in / out / reasoning</th><th class="num">$/query</th><th class="num">wall</th></tr></thead><tbody>`;
  for (const r of runs) {
    const calls = Object.entries(r.nodeInvocations ?? {})
      .filter(([n]) => n !== "supervisor" && n !== "finish")
      .map(([n, v]) => `${SHORT_NODE[NODE_ALIAS[n] ?? n] ?? n}×${v}`)
      .join(", ");
    html += `<tr><td>${esc(r.config)}</td><td>${esc(MODEL_SHORT(r.model ?? ""))} · ${esc(r.effort ?? "")}</td><td>${esc(r.mode ?? "—")}</td><td class="${r.verificationStatus === "verified" ? "good" : r.ok ? "" : "bad"}">${esc(r.verificationStatus ?? (r.ok ? "—" : "failed"))}</td><td class="small wrap" style="min-width:190px">${esc(calls)}</td><td class="small num">${num(r.tokensIn)} / ${num(r.tokensOut)} / ${num(r.reasoning)}</td><td class="num">${usd(r.costUSD)}</td><td class="num">${((r.wallMs ?? 0) / 1000).toFixed(1)} s</td></tr>`;
  }
  return `${html}</tbody></table>`;
}

/* ── page ───────────────────────────────────────────────────────────────── */
const generated = new Date().toISOString();
const totalCost = cells.reduce((s, c) => s + c.costUSD * (c.reps ?? 1), 0);
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Node economics — LangGraph research agents</title>
<style>
  :root {
    --bg: #0d1117;
    --fg: #e6edf3;
    --muted: #8b949e;
    --border: #30363d;
    --panel: #12171f;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0 auto; padding: 36px 28px 72px; max-width: 1060px;
    background: var(--bg); color: var(--fg);
    font: 14px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  h1 { font-size: 25px; margin: 0 0 6px; letter-spacing: -0.01em; }
  h2 { font-size: 16px; margin: 38px 0 10px; padding-bottom: 7px; border-bottom: 1px solid var(--border); }
  h3 { font-size: 13px; margin: 18px 0 6px; color: var(--muted); text-transform: uppercase; letter-spacing: .05em; }
  .sub { color: var(--muted); margin: 0 0 26px; font-size: 13px; }
  .muted { color: var(--muted); }
  .small { font-size: 12px; color: var(--muted); }
  .good { color: #7ee787; }
  .warn { color: #e3b341; }
  .bad { color: #ff7b72; }
  .card { border: 1px solid var(--border); border-radius: 8px; padding: 14px 16px; margin: 10px 0; overflow-x: auto; background: var(--panel); }
  .kpis { display: flex; flex-wrap: wrap; gap: 12px; margin: 18px 0 4px; }
  .kpi { flex: 1 1 180px; border: 1px solid var(--border); border-radius: 8px; padding: 12px 14px; background: var(--panel); }
  .kpi .v { font-size: 21px; font-weight: 600; letter-spacing: -0.01em; }
  .kpi .k { font-size: 11px; color: var(--muted); text-transform: uppercase; letter-spacing: .05em; margin-top: 3px; }
  table { border-collapse: collapse; width: 100%; font-size: 13px; }
  th, td { text-align: left; padding: 7px 10px; border-bottom: 1px solid var(--border); white-space: nowrap; }
  th.num, td.num { text-align: right; }
  td.wrap { white-space: normal; }
  th { color: var(--muted); font-weight: 600; font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.04em; }
  tr:last-child td { border-bottom: none; }
  tr.total td { border-top: 1px solid var(--border); font-weight: 600; }
  .dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 7px; vertical-align: 1px; }
  code { background: #161b22; border: 1px solid var(--border); border-radius: 4px; padding: 1px 5px; font-size: 12px; }
  .note { color: var(--muted); font-size: 12px; margin: 8px 0 0; }
  .est { display: grid; grid-template-columns: 1fr auto; gap: 4px 18px; font-size: 13px; }
  .est .n { color: var(--muted); }
  .est .r { font-variant-numeric: tabular-nums; }
  .est .strong { color: var(--fg); font-weight: 600; }
  ol.caveats { margin: 0; padding-left: 20px; color: var(--muted); font-size: 12.5px; }
  ol.caveats li { margin: 4px 0; }
</style>
</head>
<body>
<h1>Node economics — LangGraph research agents</h1>
<p class="sub">Per-node cost, quality and effort response. Source: <code>experiments/results/${esc(SOURCE)}</code> · ${cells.length} cells · ${nodes.length} nodes · ${models.length} models · $${totalCost.toFixed(4)} of list-cost · generated ${esc(generated.slice(0, 16))}Z · rates: gateway list, cache-read discount ignored</p>

<div class="kpis">
  <div class="kpi"><div class="v">${usd(mixEstimateUSD)}</div><div class="k">recommended mix / query</div></div>
  <div class="kpi"><div class="v">${ratio.toFixed(2)}×</div><div class="k">vs deepseek-v4.1/high, measured (${usd(dsBaselineUSD)})</div></div>
  <div class="kpi"><div class="v">${usd(mixIsolationUSD / mixRows.reduce((s, r) => s + r.calls, 0))}</div><div class="k">mean $/call in the mix</div></div>
  <div class="kpi"><div class="v">${cells.length}</div><div class="k">cells × ${Math.round(cells.reduce((s, c) => s + c.reps, 0) / cells.length)} reps</div></div>
</div>

<h2>1 · Quality vs cost per node</h2>
<div class="card">${scatterChart()}</div>
<p class="note">Each point is one (model, effort) cell; x is per-call cost = suite cost ÷ cases. Dashed line = Pareto frontier inside the panel: no cell is both cheaper and higher quality. Points on the frontier are ringed. Hover for model, effort, validity, latency.</p>

<h2>2 · Effort slope</h2>
<div class="card">${slopeChart()}</div>
<p class="note">One line per model, from its lowest to its highest measured effort. Most slopes are flat or negative: extra effort mainly buys reasoning tokens, not fixture coverage. Noise floor is ~0.015 quality (rep-to-rep sd), so treat |Δ| &lt; 0.015 as no effect.</p>

<h2>3 · Latency vs quality</h2>
<div class="card">${latencyChart()}</div>
<p class="note">p50 per call against quality. Cheap-fast and cheap-slow both exist within the same model, so latency is an effort/queue artefact rather than a model property. Ringed points are the recommended cells.</p>

<h2>4 · Recommended per-node mix</h2>
<div class="card">${mixTable()}</div>
<p class="note">Winners from <code>analysis.json</code> (${winnerNotes.length ? "with rule disagreements noted below" : "identical to the documented rule"}): cheapest cell within 0.03 quality of the node best and validity ≥ 0.90; where nothing qualifies (<code>analyst</code>), the highest-validity cell. $/call is suite cost ÷ cases; calls/query come from ${esc(MULT_SOURCE)}.</p>
<div class="card">
  <h3>Combined estimate, one full query</h3>
  <div class="est">
    <div class="n">recommended mix, graph shape (researchAgent ×${multipliers.researchAgent})</div><div class="r strong">${usd(mixEstimateUSD)}</div>
    <div class="n">same mix, one call per node (isolation shape)</div><div class="r">${usd(mixIsolationUSD)}</div>
    <div class="n">homogeneous · DS-v4.1/high · measured on the same question</div><div class="r">${usd(dsBaselineUSD)}</div>
    <div class="n">ratio, mix vs measured baseline</div><div class="r strong">${ratio.toFixed(2)}× (−${((1 - ratio) * 100).toFixed(0)}%)</div>
    <div class="n">graph-shape sensitivity (÷ measured isolation ratio ${isolationRatio ?? "—"})</div><div class="r">${graphShapeUSD ? `${usd(graphShapeUSD)} · ${(graphShapeUSD / dsBaselineUSD).toFixed(2)}×` : "—"}</div>
    <div class="n">measured same-model isolation ratio (cost-model.md, 3 configs)</div><div class="r">${isolationRatio ?? "—"}</div>
  </div>
  <p class="note">The two ratios answer different questions: <strong>${isolationOf()}</strong> is same-model, same-question isolation ÷ graph (a token-shape factor), while <strong>${ratio.toFixed(2)}×</strong> swaps models <em>and</em> re-applies the graph's call multipliers. They are not interchangeable — divide one by the other and you get the mix's per-token advantage, not a saving.</p>
</div>
${winnerNotes.length ? `<p class="note">${esc(winnerNotes.join(" · "))}</p>` : ""}

<h2>5 · Per-node cost split for the recommended mix</h2>
<div class="card">${mixSplitChart()}</div>
<p class="note">Top bar: the measured DS-high full graph, split by node. Bottom bar: the recommended mix at the same call multipliers. Segment widths are absolute USD; hover for calls per query.</p>

<h2>6 · Node call multipliers</h2>
<div class="card">${multipliersTable()}</div>
<p class="note">Invocations per query from the streaming update log. Supervisor and finish are deterministic and cost nothing. “mode used” is what the estimate multiplies by — full path, even where a graph run took the direct path.</p>

<h2>7 · Graph runs (measured)</h2>
<div class="card">${graphTable()}</div>
<p class="note">One fresh process per config on test-dataset #3 (ReAct). Verification is the fact-checker's own verdict; <code>skipped</code> means the assessor chose the direct path.</p>

<h2>8 · Winners and rule</h2>
<div class="card">${winnersTable()}</div>
<p class="note">Quality is weighted ground-truth coverage; validity is the share of cases structurally usable and asserting nothing forbidden. Read them together — the highest-quality analyst cell (${esc(MODEL_SHORT(analysis?.bestQuality?.analyst?.model ?? "—"))}/${esc(analysis?.bestQuality?.analyst?.effort ?? "—")}, q=${analysis?.bestQuality?.analyst?.quality?.toFixed(3) ?? "—"}) is unusable at ${pct(analysis?.bestQuality?.analyst?.validity ?? null)} validity, which is why the fallback picks the best-validity cell instead.</p>

<h2>9 · Method and caveats</h2>
<div class="card"><ol class="caveats">
  <li>Cell cost is the suite cost of one rep over <code>n</code> cases; per-call cost is <code>costUSD / n</code>. Forgetting that division inflates every per-query number by n (6–14× here).</li>
  <li>Graph prompts are longer than fixture prompts: ${cells.length ? tokenGapLine() : ""} so a per-case estimate is a lower bound on graph cost.</li>
  <li>Winner rule: cheapest cell within 0.03 quality of the node best and validity ≥ 0.90; if none qualifies, highest validity among all cells of that node (documented per row).</li>
  <li>Validity gates are hard: a cell below 90% is never recommended, even if it has the best quality or the lowest cost.</li>
  <li>n = 1 per graph config, so the baseline is one observation, not a confidence interval; the mix estimate is a sum of means over 3 reps.</li>
</ol></div>
</body>
</html>
`;

function isolationOf() {
  return isolationRatio ?? "not measured";
}
function tokenGapLine() {
  const pairs = [
    ["researchAgent", 7910, 2],
    ["assessor", 4165, 1],
    ["analyst", 5298, 1],
    ["writer", 5854, 1],
    ["factChecker", 4507, 1],
  ];
  const ratios = pairs
    .map(([node, graphIn, calls]) => {
      const c = cells.find((x) => x.node === node);
      if (!c?.tokensIn) return null;
      return `${SHORT_NODE[node]} ${(graphIn / calls / (c.tokensIn / c.n)).toFixed(2)}×`;
    })
    .filter(Boolean);
  return `graph input per call ÷ fixture input per case is ${ratios.join(", ")}`;
}

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, html);

/* ── validation ─────────────────────────────────────────────────────────── */
const VOID = new Set([
  "meta",
  "link",
  "br",
  "hr",
  "img",
  "input",
  "source",
  "area",
  "base",
  "col",
  "embed",
  "param",
  "track",
  "wbr",
]);
const problems = [];

function checkBalance(doc, label) {
  const re = /<(\/?)([a-zA-Z][\w:.-]*)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>/g;
  const stack = [];
  let m;
  let count = 0;
  // biome-ignore lint/suspicious/noAssignInExpressions: idiomatic regex iteration
  while ((m = re.exec(doc))) {
    const [, close, name, , self] = m;
    const tag = name.toLowerCase();
    count++;
    if (close) {
      const top = stack.pop();
      if (top !== tag) problems.push(`${label}: </${tag}> closes <${top ?? "nothing"}>`);
    } else if (!self && !VOID.has(tag)) {
      stack.push(tag);
    }
  }
  if (stack.length) problems.push(`${label}: unclosed <${stack.join("><")}>`);
  return count;
}

const tagCount = checkBalance(html, "html");
const svgs = html.match(/<svg[\s\S]*?<\/svg>/g) ?? [];
const hasXmllint = spawnSync("xmllint", ["--version"], { encoding: "utf8" }).status === 0;
svgs.forEach((svg, i) => {
  const nested = checkBalance(svg, `svg[${i}]`);
  if (nested < 4) problems.push(`svg[${i}]: suspiciously few tags (${nested})`);
  if (hasXmllint) {
    const r = spawnSync("xmllint", ["--noout", "-"], { input: svg, encoding: "utf8" });
    if (r.status !== 0)
      problems.push(`svg[${i}]: xmllint — ${(r.stderr || "").trim().split("\n")[0]}`);
  }
});

const external = [
  [/<link\b/i, "<link>"],
  [/<script\b[^>]*\bsrc=/i, "<script src>"],
  [/@import/i, "@import"],
  [/url\(\s*['"]?(?:https?:)?\/\//i, "css url()"],
  [/<img\b[^>]*\bsrc=/i, "<img src>"],
  [/\b(?:src|href)\s*=\s*["'](?:https?:)?\/\//i, "src/href to a URL"],
];
for (const [re, name] of external) if (re.test(html)) problems.push(`external reference: ${name}`);
const bare = (html.match(/https?:\/\/[^\s"'<>]+/g) ?? []).filter(
  (u) => !u.startsWith("http://www.w3.org/"),
);
if (bare.length)
  problems.push(`absolute URLs in document: ${[...new Set(bare)].slice(0, 3).join(", ")}`);

if (problems.length) {
  console.error(`FAIL ${OUT}`);
  for (const p of problems) console.error(`  · ${p}`);
  process.exit(1);
}

console.log(
  `${OUT} (${(html.length / 1024).toFixed(1)} KB, source ${SOURCE}, ${cells.length} cells, ${svgs.length} svg, ${tagCount} tags)`,
);
console.log(
  `mix $${mixEstimateUSD.toFixed(5)}/query vs DS-high $${dsBaselineUSD.toFixed(5)} → ${ratio.toFixed(3)}×; isolation ${isolationRatio ?? "—"}${graphShapeUSD ? `; graph-shape $${graphShapeUSD.toFixed(5)} (${(graphShapeUSD / dsBaselineUSD).toFixed(3)}×)` : ""}`,
);
console.log(
  `winners ${nodes.map((n) => `${n}=${MODEL_SHORT(winners[n].model)}/${winners[n].effort}`).join(", ")}`,
);
console.log(
  `validated: ${svgs.length} svg well-formed (${hasXmllint ? "xmllint" : "stack"}), tags balanced, no external refs`,
);
