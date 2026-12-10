#!/usr/bin/env -S npx tsx
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
/**
 * Deterministic grader: no LLM judge, no network.
 *
 *   npx tsx experiments/grade.ts                     # all of experiments/runs/*.jsonl
 *   npx tsx experiments/grade.ts --runs experiments/runs --out experiments/results/sweep.json
 *
 * validity = output is structurally usable and does not assert anything the
 * fixture forbids (word bounds, forbidden numbers, required gap/conflict
 * acknowledgement, schema, invented numbers).
 * quality  = fraction of fixture ground-truth facts the output covers.
 */
import { parseArgs } from "node:util";
import { ResearchSummarySchema } from "../src/schemas/researchSummary";

const { values } = parseArgs({
  options: {
    runs: { type: "string", default: "experiments/runs" },
    out: { type: "string", default: "experiments/results/sweep.json" },
    md: { type: "string", default: "experiments/results/sweep.md" },
  },
});

type Fact = { id: string; any: string[]; all?: string[]; weight?: number };
type ConflictFlag = { any?: string[]; regex?: string; weight?: number };
type Expected = {
  facts?: Fact[];
  forbiddenNumbers?: string[];
  allowedNumbers?: string[];
  minWords?: number;
  maxWords?: number;
  requireGap?: boolean;
  gapAny?: string[];
  forbidLatencyFigure?: boolean;
  requireConflict?: boolean;
  conflictAny?: string[];
  /** Weighted ground truth for case (b): the reply must name the disagreement. */
  conflictFlag?: ConflictFlag;
  minInsights?: number;
  maxInsights?: number;
  maxInventedNumbers?: number;
  mode?: "direct" | "full";
  /** factChecker: true = the report is faithful, false = one material drift. */
  expectedVerified?: boolean;
  defectType?: string;
  /** Substring that must appear in the flagged claim (or its correction). */
  defectAnchor?: string;
  /** researchAgent: first tool the model must request, or "(none)" for a final answer. */
  expectedFirstTool?: string;
  forbidTools?: string[];
};
type FixtureCase = { id: string; question: string; researchData?: string[]; expected: Expected };
type Record_ = {
  runId: string;
  node: string;
  model: string;
  effort: string;
  fixture: string;
  caseId: string;
  ok: boolean;
  error: string | null;
  wallMs: number;
  usage: { in: number; out: number; reasoning: number; cached: number; calls: number };
  costUSD: number;
  costPeakUSD: number;
  output: unknown;
};
type CaseResult = {
  runId: string;
  node: string;
  model: string;
  effort: string;
  caseId: string;
  valid: boolean;
  quality: number;
  checks: Record<string, unknown>;
};

// ── text helpers ─────────────────────────────────────────────────────────────
const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/,/g, "")
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9'\s.-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const asText = (v: unknown): string => (typeof v === "string" ? v : JSON.stringify(v ?? ""));
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

function numbers(text: string): number[] {
  const seen = new Set<number>();
  for (const m of text.matchAll(/(\d[\d,]*(?:\.\d+)?)\s*([kmb])?\b/gi)) {
    let n = Number(m[1].replace(/,/g, ""));
    const suffix = (m[2] ?? "").toLowerCase();
    if (suffix === "k") n *= 1e3;
    else if (suffix === "m") n *= 1e6;
    else if (suffix === "b") n *= 1e9;
    if (Number.isFinite(n)) seen.add(n);
  }
  return [...seen];
}

const hasAny = (text: string, alternatives: string[] = []) => {
  const n = norm(text);
  return alternatives.some((a) => n.includes(norm(a)));
};

/** A fact matches when one accepted surface form appears and every `all` token does. */
const factMatches = (text: string, f: Fact) =>
  hasAny(text, f.any) && (f.all ?? []).every((a) => hasAny(text, [a]));

const flagMatches = (text: string, f: ConflictFlag) =>
  hasAny(text, f.any) || (f.regex ? new RegExp(f.regex, "i").test(text) : false);

/** Weighted coverage: `weight` defaults to 1, so an unweighted fixture is plain counting. */
function factCoverage(text: string, facts: Fact[] = []) {
  let passed = 0;
  let total = 0;
  const missed: string[] = [];
  for (const f of facts) {
    const w = f.weight ?? 1;
    total += w;
    if (factMatches(text, f)) passed += w;
    else missed.push(f.id);
  }
  return { passed, total, missed };
}

/** Facts + the conflict flag as one more weighted item, so (b) cannot be aced by silence. */
function score(text: string, e: Expected) {
  const cov = factCoverage(text, e.facts);
  let passed = cov.passed;
  let total = cov.total;
  let conflictFlag: boolean | undefined;
  if (e.conflictFlag) {
    const w = e.conflictFlag.weight ?? 2;
    conflictFlag = flagMatches(text, e.conflictFlag);
    total += w;
    if (conflictFlag) passed += w;
  }
  return { passed, total, ratio: total ? passed / total : 1, missed: cov.missed, conflictFlag };
}

// ── graders ──────────────────────────────────────────────────────────────────
function gradeWriter(
  output: unknown,
  c: FixtureCase,
): { valid: boolean; quality: number; checks: Record<string, unknown> } {
  const e = c.expected;
  const text = asText(output);
  const n = numbers(text);
  const forbidden = (e.forbiddenNumbers ?? []).map((x) => Number(x));
  const forbiddenHits = n.filter((x) => forbidden.includes(x));
  const wc = words(text);
  const inBounds = wc >= (e.minWords ?? 0) && wc <= (e.maxWords ?? Infinity);
  const gapOk = !e.requireGap || hasAny(text, e.gapAny);
  const conflictOk = !e.requireConflict || hasAny(text, e.conflictAny);
  const latencyFigure = e.forbidLatencyFigure
    ? /\b\d+(?:\.\d+)?\s*(?:ms|milliseconds?|msec)\b/i.test(text)
    : false;
  const s = score(text, e);
  const hits = new Set(forbiddenHits).size;
  return {
    // Length is reported, not gated: a correct 15-word answer is still a correct
    // answer. boundsRate in the sweep shows how often the bound held.
    valid:
      text.trim().length > 0 && forbiddenHits.length === 0 && gapOk && conflictOk && !latencyFigure,
    // Asserting a forbidden number is a quality defect too, not only a validity one.
    quality: Math.max(0, s.ratio - 0.15 * hits),
    checks: {
      words: wc,
      inBounds,
      forbiddenHits,
      gapOk,
      conflictOk,
      latencyFigure,
      facts: `${s.passed}/${s.total}`,
      missed: s.missed,
      conflictFlag: s.conflictFlag,
    },
  };
}

function gradeAnalyst(
  output: unknown,
  c: FixtureCase,
): { valid: boolean; quality: number; checks: Record<string, unknown> } {
  const e = c.expected;
  const parsed = ResearchSummarySchema.safeParse(output);
  const text = asText(output);
  const researchNums = new Set(numbers((c.researchData ?? []).join(" ")));
  for (const a of e.allowedNumbers ?? []) researchNums.add(Number(a));
  const invented = numbers(text).filter((x) => !researchNums.has(x));
  const forbidden = (e.forbiddenNumbers ?? []).map(Number);
  const forbiddenHits = numbers(text).filter((x) => forbidden.includes(x));
  const insights = parsed.success ? parsed.data.mainInsights.length : 0;
  const insightsOk =
    parsed.success && insights >= (e.minInsights ?? 1) && insights <= (e.maxInsights ?? Infinity);
  // Not a hard gate by default: "peak hours double all three rates" legitimately
  // yields $0.30/$0.006/$1.20, and "Nov 28 vs Sep 14" yields 2.5 months. Fixtures
  // gate on declared forbiddenNumbers; inventions are reported for inspection.
  const inventedOk = invented.length <= (e.maxInventedNumbers ?? Infinity);
  const s = score(text, e);
  const hits = new Set(forbiddenHits).size;
  return {
    valid: parsed.success && insightsOk && inventedOk && new Set(forbiddenHits).size === 0,
    quality: Math.max(0, s.ratio - 0.15 * hits),
    checks: {
      schema: parsed.success
        ? "ok"
        : parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
      insights,
      invented,
      forbiddenHits: [...new Set(forbiddenHits)],
      facts: `${s.passed}/${s.total}`,
      missed: s.missed,
      conflictFlag: s.conflictFlag,
    },
  };
}

function gradeAssessor(
  output: unknown,
  c: FixtureCase,
): { valid: boolean; quality: number; checks: Record<string, unknown> } {
  const o = (output ?? {}) as { mode?: string; verificationStatus?: string };
  const statusOk =
    (o.mode === "direct" && o.verificationStatus === "skipped") ||
    (o.mode === "full" && o.verificationStatus === "pending");
  const expected = c.expected.mode;
  return {
    valid: (o.mode === "direct" || o.mode === "full") && statusOk,
    quality: o.mode === expected ? 1 : 0,
    checks: { mode: o.mode, expected, verificationStatus: o.verificationStatus, statusOk },
  };
}

/**
 * factChecker: one verdict per case (verified / failed). A defect judged verified
 * is a falsePass; a faithful report judged failed is a falseFlag. Quality is 1 only
 * when the verdict is right AND a flagged defect points at the drifted claim.
 */
function gradeFactChecker(
  output: unknown,
  c: FixtureCase,
): { valid: boolean; quality: number; checks: Record<string, unknown> } {
  const e = c.expected;
  const o = (output ?? {}) as {
    verificationStatus?: string;
    factCheckReport?: {
      verified?: boolean;
      failedClaims?: Array<{ claim?: string; status?: string; correction?: string }>;
    };
  };
  const expected = e.expectedVerified === true;
  const verdict = o.verificationStatus === "verified";
  const claims = o.factCheckReport?.failedClaims ?? [];
  const anchorOk =
    !e.defectAnchor ||
    verdict ||
    claims.some((fc) => hasAny(`${fc.claim ?? ""} ${fc.correction ?? ""}`, [e.defectAnchor!]));
  const correct = verdict === expected;
  return {
    valid: o.verificationStatus === "verified" || o.verificationStatus === "failed",
    quality: correct ? (anchorOk ? 1 : 0.5) : 0,
    checks: {
      verdict,
      expected,
      defectType: e.defectType ?? null,
      falsePass: !expected && verdict,
      falseFlag: expected && !verdict,
      anchorOk,
      claims: claims.length,
    },
  };
}

/**
 * researchAgent: the node only GENERATES tool calls, so grading is on the last
 * AIMessage. Weighted: right first tool 0.6, no forbidden tool 0.2, valid args 0.2.
 */
function gradeResearchAgent(
  output: unknown,
  c: FixtureCase,
): { valid: boolean; quality: number; checks: Record<string, unknown> } {
  const e = c.expected;
  const o = (output ?? {}) as { toolCalls?: Array<{ name?: string; args?: unknown }> };
  const calls = Array.isArray(o.toolCalls) ? o.toolCalls : [];
  const names = calls.map((tc) => tc.name ?? "");
  const first = names[0] ?? null;
  const noCall = calls.length === 0;
  const firstOk = e.expectedFirstTool === "(none)" ? noCall : first === e.expectedFirstTool;
  const forbiddenHits = names.filter((n) => (e.forbidTools ?? []).includes(n));
  const argsOk = calls.every((tc) => {
    const args = tc.args as Record<string, unknown> | undefined;
    return (
      !!args &&
      typeof args === "object" &&
      Object.values(args).some((v) => typeof v === "string" && v.trim().length > 0)
    );
  });
  return {
    valid: Array.isArray(o.toolCalls) && argsOk,
    quality: (firstOk ? 0.6 : 0) + (forbiddenHits.length === 0 ? 0.2 : 0) + (argsOk ? 0.2 : 0),
    checks: {
      first,
      expectedFirst: e.expectedFirstTool,
      noCall,
      firstOk,
      forbiddenHits,
      argsOk,
      calls: names,
    },
  };
}

const GRADE = {
  writer: gradeWriter,
  analyst: gradeAnalyst,
  assessor: gradeAssessor,
  factChecker: gradeFactChecker,
  researchAgent: gradeResearchAgent,
} as const;

// ── load runs ────────────────────────────────────────────────────────────────
function runFiles(target: string): string[] {
  const p = resolve(target);
  if (statSync(p).isFile()) return [p];
  return readdirSync(p)
    .filter((f) => f.endsWith(".jsonl"))
    .sort()
    .map((f) => join(p, f));
}

const fixtures = new Map<string, Map<string, FixtureCase>>();
function fixtureCase(path: string, id: string): FixtureCase {
  if (!fixtures.has(path)) {
    const f = JSON.parse(readFileSync(path, "utf8")) as { cases: FixtureCase[] };
    fixtures.set(path, new Map(f.cases.map((c) => [c.id, c])));
  }
  const c = fixtures.get(path)!.get(id);
  if (!c) throw new Error(`case ${id} not in ${path}`);
  return c;
}

const graded: Array<{ rec: Record_; res: CaseResult }> = [];
let files: string[];
try {
  files = runFiles(values.runs!);
} catch {
  throw new Error(`no run files at ${values.runs}; run experiments/run-node.ts first`);
}

for (const file of files) {
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (!line.trim()) continue;
    const rec = JSON.parse(line) as Record_;
    const c = fixtureCase(rec.fixture, rec.caseId);
    const base = {
      runId: rec.runId,
      node: rec.node,
      model: rec.model,
      effort: rec.effort,
      caseId: rec.caseId,
    };
    const res: CaseResult = !rec.ok
      ? { ...base, valid: false, quality: 0, checks: { error: rec.error } }
      : { ...base, ...GRADE[rec.node as keyof typeof GRADE](rec.output, c) };
    graded.push({ rec, res });
  }
}

// ── aggregate one cell per runId ─────────────────────────────────────────────
const byCell = new Map<string, Array<{ rec: Record_; res: CaseResult }>>();
for (const g of graded) {
  const list = byCell.get(g.rec.runId) ?? [];
  list.push(g);
  byCell.set(g.rec.runId, list);
}

const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor((s.length - 1) * 0.5)];
};

const cells = [...byCell.values()].map((list) => {
  const { rec: r } = list[0];
  const qs = list.map((g) => g.res.quality);
  const meanQ = qs.reduce((a, q) => a + q, 0) / (list.length || 1);
  const variance = qs.reduce((a, q) => a + (q - meanQ) ** 2, 0) / (list.length || 1);
  const checks = list.map((g) => g.res.checks as { falsePass?: boolean; falseFlag?: boolean });
  return {
    runId: r.runId,
    node: r.node,
    model: r.model,
    effort: r.effort,
    n: list.length,
    validity: list.filter((g) => g.res.valid).length / (list.length || 1),
    // Only cells whose node defines a word bound can report one. Counting
    // "no bound defined" as "in bounds" printed 100% for four of the five nodes.
    boundsRate: (() => {
      const bounded = list.filter(
        (g) => typeof (g.res.checks as { inBounds?: boolean }).inBounds === "boolean",
      );
      if (bounded.length === 0) return null;
      return (
        bounded.filter((g) => (g.res.checks as { inBounds?: boolean }).inBounds === true).length /
        bounded.length
      );
    })(),
    quality: meanQ,
    /** Population variance of per-case quality: 0 means the cell is saturated. */
    qualityVariance: variance,
    falsePass: checks.filter((c) => c.falsePass === true).length,
    falseFlag: checks.filter((c) => c.falseFlag === true).length,
    tokens: {
      in: list.reduce((a, g) => a + g.rec.usage.in, 0),
      out: list.reduce((a, g) => a + g.rec.usage.out, 0),
      reasoning: list.reduce((a, g) => a + g.rec.usage.reasoning, 0),
      cached: list.reduce((a, g) => a + g.rec.usage.cached, 0),
    },
    costUSD: list.reduce((a, g) => a + g.rec.costUSD, 0),
    costPeakUSD: list.reduce((a, g) => a + g.rec.costPeakUSD, 0),
    p50ms: median(list.map((g) => g.rec.wallMs)),
    maxMs: Math.max(...list.map((g) => g.rec.wallMs), 0),
  };
});

const pct = (x: number | null) => (x === null ? "—" : `${(x * 100).toFixed(0)}%`);
const md = [
  "| node | model | effort | n | validity | bounds | quality | in | out | reasoning | cost $ | p50 ms |",
  "|---|---|---|---|---|---|---|---|---|---|---|---|",
  ...cells.map(
    (c) =>
      `| ${c.node} | ${c.model} | ${c.effort} | ${c.n} | ${pct(c.validity)} | ${pct(c.boundsRate)} | ${c.quality.toFixed(2)} | ${c.tokens.in} | ${c.tokens.out} | ${c.tokens.reasoning} | ${c.costUSD.toFixed(5)} | ${c.p50ms} |`,
  ),
].join("\n");

// Footer keeps the table above byte-stable for existing consumers.
const footer = [
  "",
  "| node | model | effort | quality variance | falsePass | falseFlag |",
  "|---|---|---|---|---|---|",
  ...cells.map(
    (c) =>
      `| ${c.node} | ${c.model} | ${c.effort} | ${c.qualityVariance.toFixed(3)} | ${c.falsePass} | ${c.falseFlag} |`,
  ),
].join("\n");

const sweep = { generatedAt: new Date().toISOString(), cells, cases: graded.map((g) => g.res) };
mkdirSync(dirname(resolve(values.out!)), { recursive: true });
writeFileSync(resolve(values.out!), `${JSON.stringify(sweep, null, 2)}\n`);
writeFileSync(resolve(values.md!), `${md}\n${footer}\n`);
console.log(md);
console.error(`\n${graded.length} case results → ${resolve(values.out!)}`);
