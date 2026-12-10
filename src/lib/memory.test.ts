import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getVectorStore } from "./memory";

// Mock the OpenAIEmbeddings to prevent actual API calls during the test
vi.mock("@langchain/openai", () => {
  return {
    OpenAIEmbeddings: class {
      embedDocuments = vi.fn().mockResolvedValue([[0.1, 0.2, 0.3]]);
      embedQuery = vi.fn().mockResolvedValue([0.1, 0.2, 0.3]);
    },
  };
});

describe("getVectorStore", () => {
  const _TEST_DB_DIR = path.join(__dirname, "..", "..", "data", "lancedb_test");

  beforeEach(() => {
    // Embeddings are built on first use, which needs a configured endpoint even
    // though `@langchain/openai` is mocked below.
    vi.stubEnv("LLM_BASE_URL", "http://localhost:1/v1");
    vi.stubEnv("LLM_API_KEY", "test-key");
    vi.stubEnv("EMBEDDINGS_MODEL", "test-embeddings");

    // Override process.cwd to use a test-specific directory so we don't mess with real data
    vi.spyOn(process, "cwd").mockReturnValue(
      path.join(__dirname, "..", "..", "data", "lancedb_test_env"),
    );

    // Create the dummy dir if it doesn't exist so process.cwd() has a place
    const mockCwdPath = path.join(__dirname, "..", "..", "data", "lancedb_test_env");
    if (!fs.existsSync(mockCwdPath)) {
      fs.mkdirSync(mockCwdPath, { recursive: true });
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    // Clean up test database directory
    const mockCwdPath = path.join(__dirname, "..", "..", "data", "lancedb_test_env");
    if (fs.existsSync(mockCwdPath)) {
      fs.rmSync(mockCwdPath, { recursive: true, force: true });
    }
  });

  it("should initialize the vector store empty but with a schema", async () => {
    // 1. Get the vector store (this should trigger initialization)
    const vectorStore = await getVectorStore();

    expect(vectorStore).toBeDefined();

    // 2. A search on an empty table should return empty array, not throw
    const results_empty = await vectorStore.similaritySearch("test query", 1);
    expect(results_empty).toEqual([]);

    // 3. Adding a document should work now that the schema exists
    await vectorStore.addDocuments([
      {
        pageContent: "Test content",
        metadata: { source: "test" },
      },
    ]);

    const results = await vectorStore.similaritySearch("Test content", 1);
    expect(results.length).toBe(1);
    expect(results[0].pageContent).toBe("Test content");
  });
});
