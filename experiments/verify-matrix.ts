/**
 * Re-derives the numbers the README attributes to the committed matrix, from
 * experiments/results/final/cells.json, and re-hashes the inputs the matrix was
 * produced from. Deterministic and offline, so CI can assert the README claim.
 *
 *   yarn exp:verify
 *
 * Hard failures: fixture hashes (the ground truth changed → matrix is stale) and
 * every figure quoted in README.md. Harness drift (run-node.ts / grade.ts /
 * prices.json) is a warning: editing the grader does not change past results,
 * it only means the next matrix must be regenerated.
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

type Cell = {
  node: string;
  model: string;
  effort: string;
  reps: number;
  n: number;
  qualityMean: number;
  qualitySd: number;
  validity: number;
  validitySd: number;
  costUSD: number;
  perCase: Record<string, { quality: number; validity: number }>;
};

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (relative: string): string => readFileSync(path.join(ROOT, relative), "utf8");

const matrix = JSON.parse(read("experiments/results/final/cells.json"));
const cells: Cell[] = matrix.cells;
const repsPerCell: number = matrix.repsPerCell;
const shaFile = read("experiments/results/final/fixtures.sha256").trim().split("\n");
// Prose wraps: collapse newlines so a check is not defeated by a line break.
const readme = read("README.md").replace(/\s+/g, " ");

/** Best cell per node: highest quality, cheapest on ties (README "best cell" table). */
const bestByQuality = (group: Cell[]): Cell =>
  [...group].sort((a, b) => b.qualityMean - a.qualityMean || a.costUSD - b.costUSD)[0];

/** Documented winner rule: cheapest cell within 0.03 quality of the node's best, validity ≥ 0.9. */
function winner(group: Cell[]): Cell {
  const best = bestByQuality(group);
  const qualified = group.filter(
    (c) => c.qualityMean >= best.qualityMean - 0.03 && c.validity >= 0.9,
  );
  return qualified.length > 0
    ? qualified.sort((a, b) => a.costUSD - b.costUSD)[0]
    : [...group].sort((a, b) => b.validity - a.validity)[0];
}

const failures: string[] = [];
const warnings: string[] = [];

function check(ok: boolean, message: string, actual = "", expected = ""): void {
  if (ok) console.log(`ok   ${message}`);
  else failures.push(`${message}${actual ? ` — actual ${actual}, expected ${expected}` : ""}`);
}

// ── shape ────────────────────────────────────────────────────────────────
const nodes = [...new Set(cells.map((c) => c.node))].sort();
const combos = [...new Set(cells.map((c) => `${c.model}|${c.effort}`))];
check(cells.length === 45, `matrix has 45 cells`, String(cells.length), "45");
check(combos.length === 9, "matrix covers 9 model/effort combos", String(combos.length), "9");
check(nodes.length === 5, "matrix covers 5 nodes", nodes.join(","), "5 nodes");

// ── aggregates match their own per-case data ─────────────────────────────
let badAggregate = 0;
for (const cell of cells) {
  const cases = Object.values(cell.perCase);
  const mean = (pick: (c: { quality: number; validity: number }) => number) =>
    cases.reduce((sum, c) => sum + pick(c), 0) / cases.length;
  const drift =
    Math.abs(mean((c) => c.quality) - cell.qualityMean) > 1e-9 ||
    Math.abs(mean((c) => c.validity) - cell.validity) > 1e-9 ||
    cases.length !== cell.n ||
    cell.reps !== 3;
  if (drift) badAggregate += 1;
}
check(
  badAggregate === 0,
  "every cell's mean/sd match its per-case data",
  String(badAggregate),
  "0",
);

// ── fixtures unchanged ───────────────────────────────────────────────────
for (const line of shaFile) {
  const [expected, file] = line.trim().split(/\s+/);
  if (!file) continue;
  const actual = createHash("sha256")
    .update(readFileSync(path.join(ROOT, file)))
    .digest("hex");
  const isHarness = !file.includes("/fixtures/");
  if (actual === expected) console.log(`ok   sha256 ${file}`);
  else if (isHarness) warnings.push(`harness changed since the matrix: ${file}`);
  else failures.push(`fixture changed since the matrix: ${file} — re-run the matrix`);
}

// ── README: best-cell table ─────────────────────────────────────────────
for (const node of nodes) {
  const group = cells.filter((c) => c.node === node);
  const best = bestByQuality(group);
  const row = new RegExp(
    `\\| ${node} \\| ([^|]+?) \\| ([\\d.]+) ± ([\\d.]+) \\| (\\d+)% ± (\\d+)% \\| \\$([\\d.]+) \\|`,
  ).exec(readme);
  if (!row) {
    failures.push(`README has no best-cell row for ${node}`);
    continue;
  }
  const [, label, quality, qualitySd, validity, validitySd, cost] = row;
  const expectedLabel = `${best.model} · ${best.effort}`;
  const ok =
    label.trim() === expectedLabel &&
    quality === best.qualityMean.toFixed(3) &&
    qualitySd === best.qualitySd.toFixed(3) &&
    validity === `${Math.round(best.validity * 100)}` &&
    validitySd === `${Math.round(best.validitySd * 100)}` &&
    cost === best.costUSD.toFixed(5);
  check(
    ok,
    `README best cell for ${node} (${expectedLabel})`,
    `${label.trim()} · ${quality} ± ${qualitySd} · ${validity}% ± ${validitySd}% · $${cost}`,
    `${expectedLabel} · ${best.qualityMean.toFixed(3)} ± ${best.qualitySd.toFixed(3)} · ` +
      `${Math.round(best.validity * 100)}% ± ${Math.round(best.validitySd * 100)}% · $${best.costUSD.toFixed(5)}`,
  );
}

// ── README: the winner mix shipped in .env.example ──────────────────────
for (const node of nodes) {
  const pick = winner(cells.filter((c) => c.node === node));
  const short = `${pick.model.split("/").pop()}/${pick.effort}`;
  check(readme.includes(`\`${node}\` ${short}`), `README names ${node} winner ${short}`);
}

// ── README: total cost (costUSD is per rep; the suite paid repsPerCell times) ──
const total = cells.reduce((sum, c) => sum + c.costUSD, 0) * repsPerCell;
check(
  readme.includes(`$${total.toFixed(4)}`),
  `README quotes the matrix total $${total.toFixed(4)}`,
);

// ── report ──────────────────────────────────────────────────────────────
if (warnings.length > 0)
  console.warn(
    `warn ${warnings.length} harness file(s) changed since the matrix: ${warnings.map((w) => w.split(": ")[1]).join(", ")}`,
  );
if (failures.length > 0) {
  console.error(`\n${failures.length} check(s) failed:`);
  for (const failure of failures) console.error(`  ✗ ${failure}`);
  process.exit(1);
}
console.log(`\nAll README matrix figures reproduce from cells.json (${cells.length} cells).`);
