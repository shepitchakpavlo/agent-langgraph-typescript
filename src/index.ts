import "dotenv/config";
import { GRAPH_CONFIG } from "./config";
import { NODES, requireFinalReport } from "./state";

/**
 * yarn start "<question>" — runs the compiled graph in this process.
 *
 * No dev server and no remote SDK: `yarn dev` is only needed for LangGraph
 * Studio. DEMO_MODE=1 yarn start ... runs the same command with the scripted
 * model and canned tools, so this path is exercisable without keys.
 */

const QUESTION = process.argv.slice(2).join(" ").trim();
const width = Math.max(...Object.values(NODES).map((node) => node.length)) + 1;

async function main(): Promise<void> {
  if (!QUESTION) {
    console.error('Usage: yarn start "<research topic>"');
    process.exit(1);
  }

  // DEMO_MODE=1 yarn start: same no-key path as `yarn demo`. Set before the graph
  // import, because config/llm/memory resolve their endpoints at module load.
  if (process.env.DEMO_MODE === "1") {
    process.env.CHECKPOINTER ??= "memory";
    process.env.LLM_BASE_URL ??= "http://demo.invalid/v1";
    process.env.LLM_API_KEY ??= "demo";
    process.env.LLM_MODEL ??= "demo";
    process.env.EMBEDDINGS_MODEL ??= "demo";
  }

  const { app } = await import("./graph.js");

  const config = {
    configurable: { thread_id: `run-${Date.now()}` },
    recursionLimit: GRAPH_CONFIG.recursionLimit,
  };

  console.log(`\n> ${QUESTION}\n`);

  const state: Record<string, unknown> = {};
  let step = 0;

  const stream = (await app.stream(
    { userInput: QUESTION },
    { ...config, streamMode: "updates" },
  )) as AsyncIterable<Record<string, Record<string, unknown>>>;

  for await (const chunk of stream) {
    for (const [node, update] of Object.entries(chunk)) {
      step += 1;
      const keys = Object.keys(update ?? {})
        .filter((key) => key !== "messages")
        .join(", ");
      console.log(`${String(step).padStart(2)}. ${node.padEnd(width)}${keys || "—"}`);
      Object.assign(state, update);
    }
  }

  // The graph asserts this before END; re-asserting here means a caller never
  // receives a placeholder in place of a missing report.
  const { report, verificationStatus } = requireFinalReport(state as never);

  console.log(`\n${"-".repeat(72)}\n${report}\n${"-".repeat(72)}`);
  console.log(
    `verification=${verificationStatus} · ${step} node updates · thread ${config.configurable.thread_id}`,
  );
  if (verificationStatus !== "verified") {
    console.log(`\n⚠ shipped as ${verificationStatus} — see the trace above.\n`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
