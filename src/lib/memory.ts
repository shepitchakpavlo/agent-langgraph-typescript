import fs from "node:fs";
import path from "node:path";
import { type Connection, connect, type Table } from "@lancedb/lancedb";
import { Document } from "@langchain/core/documents";
import { OpenAIEmbeddings } from "@langchain/openai";
import { getEmbeddingsConfig } from "../config";

// Embeddings endpoint comes from EMBEDDINGS_BASE_URL / EMBEDDINGS_API_KEY /
// EMBEDDINGS_MODEL (.env). The table's vector length follows the first model
// used — change the model and the existing table must be rebuilt.
const TABLE_NAME = "agent_memory";
const DISTANCE = "cosine" as const;

let embeddings: OpenAIEmbeddings | undefined;

/**
 * Built on first use, never at import: `getEmbeddingsConfig()` throws when the
 * env is absent, and importing this module (unit tests, `yarn demo`, tooling)
 * must not require a configured provider.
 */
function getEmbeddings(): OpenAIEmbeddings {
  if (!embeddings) {
    const config = getEmbeddingsConfig();
    embeddings = new OpenAIEmbeddings({
      model: config.model,
      configuration: {
        apiKey: config.apiKey,
        baseURL: config.baseUrl,
      },
    });
  }
  return embeddings;
}

let connectionPromise: Promise<Connection> | undefined;
let tablePromise: Promise<Table | null> | undefined;

function getConnection(): Promise<Connection> {
  if (!connectionPromise) {
    connectionPromise = (async () => {
      const dbPath = path.join(process.cwd(), "data", "lancedb");
      fs.mkdirSync(dbPath, { recursive: true });
      return connect(dbPath);
    })();
  }
  return connectionPromise;
}

/** The table is created lazily on first save; null until then. */
function getTable(): Promise<Table | null> {
  if (!tablePromise) {
    tablePromise = (async () => {
      const db = await getConnection();
      const names = await db.tableNames();
      return names.includes(TABLE_NAME) ? db.openTable(TABLE_NAME) : null;
    })();
  }
  return tablePromise;
}

type MemoryRow = {
  text: string;
  source: string;
  timestamp: string;
  vector: number[];
};

/**
 * Minimal LangChain-vector-store-shaped wrapper over LanceDB.
 * Why not @langchain/community/vectorstores/lancedb: that package is sunsetted.
 */
export class MemoryStore {
  async addDocuments(docs: Document[]): Promise<void> {
    if (docs.length === 0) return;

    const vectors = await getEmbeddings().embedDocuments(docs.map((d) => d.pageContent));
    const rows: MemoryRow[] = docs.map((doc, i) => ({
      text: doc.pageContent,
      source: String(doc.metadata.source ?? ""),
      timestamp: String(doc.metadata.timestamp ?? new Date().toISOString()),
      vector: vectors[i],
    }));

    const existing = await getTable();
    if (existing) {
      await existing.add(rows);
    } else {
      const db = await getConnection();
      tablePromise = Promise.resolve(await db.createTable(TABLE_NAME, rows));
    }
  }

  /** Returns LangChain Documents, most similar first. */
  async similaritySearch(query: string, k = 4): Promise<Document[]> {
    const scored = await this.similaritySearchWithScore(query, k);
    return scored.map(([doc]) => doc);
  }

  /** Returns [Document, cosine distance] pairs; lower distance = closer. */
  async similaritySearchWithScore(query: string, k = 4): Promise<[Document, number][]> {
    const table = await getTable();
    if (!table) return [];

    const vector = await getEmbeddings().embedQuery(query);
    const rows = await table.vectorSearch(vector).distanceType(DISTANCE).limit(k).toArray();

    return rows.map((row) => {
      const { vector: _vector, _distance, ...metadata } = row;
      return [
        new Document({ pageContent: String(row.text ?? ""), metadata }),
        Number(_distance),
      ] as [Document, number];
    });
  }
}

const store = new MemoryStore();

/** Singleton store bound to ./data/lancedb. */
export const getVectorStore = async (): Promise<MemoryStore> => {
  await getConnection();
  return store;
};
