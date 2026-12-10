/**
 * yarn demo — the real graph, no keys.
 *
 * Sets DEMO_MODE=1 (scripted model, canned tools), CHECKPOINTER=memory and dummy
 * provider config BEFORE importing the graph, because `src/config.ts`,
 * `src/llm.ts` and `src/lib/memory.ts` resolve endpoints at module load.
 *
 *   yarn demo
 *   yarn demo "your question"
 */
import { NODES } from "./state";

const QUESTION =
  process.argv[2] ??
  "Compare LangGraph's ToolNode with a hand-written tool-calling loop.";

async function main(): Promise<void> {
  // Before the graph import below: config/llm/memory resolve env at load time.
  process.env.DEMO_MODE = "1";
  process.env.CHECKPOINTER = "memory";
  process.env.LLM_BASE_URL ??= "http://demo.invalid/v1";
  process.env.LLM_API_KEY ??= "demo";
  process.env.LLM_MODEL ??= "demo";
  process.env.EMBEDDINGS_MODEL ??= "demo";

  const width = Math.max(...Object.values(NODES).map((n) => n.length)) + 1;

  const app = (await import("./graph.js")).app;

  const stream = (await app.stream(
    { userInput: QUESTION },
    {
      streamMode: "updates",
      recursionLimit: 50,
      configurable: { thread_id: `demo-${Date.now()}` },
    },
  )) as AsyncIterable<Record<string, Record<string, unknown>>>;

  const state: Record<string, unknown> = {};
  let step = 0;

  console.log(`\n> ${QUESTION}\n`);

  for await (const chunk of stream) {
    for (const [node, update] of Object.entries(chunk)) {
      step += 1;
      const keys = Object.keys(update ?? {})
        .filter((k) => k !== "messages")
        .join(", ");
      console.log(`${String(step).padStart(2)}. ${node.padEnd(width)}${keys || "—"}`);
      Object.assign(state, update);
    }
  }

  const report = typeof state.finalReport === "string" ? state.finalReport : "";
  const status = String(state.verificationStatus ?? "unknown");

  console.log(`\n${"-".repeat(72)}\n${report}\n${"-".repeat(72)}`);
  console.log(
    `verification=${status} · writer attempts ${state.writerAttempts ?? 0} · ` +
      `researcher attempts ${state.researcherAttempts ?? 0} · ${step} node updates`,
  );
  console.log(
    "\nScripted run: the models and tool results came from src/lib/demo.ts (DEMO_MODE=1).\n" +
      "For a real run see docs/sample-run.md; for the model matrix see experiments/README.md.\n",
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
