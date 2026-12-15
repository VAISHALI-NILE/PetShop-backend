import crypto from "node:crypto";
import pg from "pg";
import config from "./config.js";
import { SCHEMA } from "./schema.js";
import { products as seedProducts } from "../seed-data.js";

// NUMERIC columns (prices) come back as strings by default; use numbers.
pg.types.setTypeParser(1700, (v) => (v === null ? null : parseFloat(v)));

export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  max: 5,
  connectionTimeoutMillis: 10000,
  idleTimeoutMillis: 30000,
});
// An idle connection dropped by the server (e.g. Neon scaling to zero) must
// not crash the process; the pool simply opens a new one next time.
pool.on("error", (err) => console.error("Postgres idle client error:", err.message));

export const query = (text, params) => pool.query(text, params);

// Run fn(client) inside a transaction; rolls back if it throws.
export async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// 24-character hex ids, the same shape the frontend already uses.
export const newId = () => crypto.randomBytes(12).toString("hex");

// Fills an empty products table with the original catalogue.
export async function seedIfEmpty(db = pool) {
  const { rows } = await db.query("SELECT count(*)::int AS n FROM products");
  if (rows[0].n > 0) return 0;
  let i = 0;
  for (const p of seedProducts) {
    await db.query(
      `INSERT INTO products (id, name, description, price, image, stock, category, sizes, discount, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, now() + ($10 || ' milliseconds')::interval, now())`,
      [newId(), p.name, p.description, p.price, p.image, p.stock, p.category, p.sizes || [], p.discount || 0, String(i++)]
    );
  }
  return seedProducts.length;
}

let ready = false;
export const dbReady = () => ready;

const RETRY_MS = 15000;

// Create tables (and seed an empty catalogue) once the database is reachable,
// retrying in the background so the API can start before the database does.
export async function initDb() {
  try {
    await pool.query(SCHEMA);
    if (config.seedOnEmpty) {
      const n = await seedIfEmpty();
      if (n) console.log(`Seeded ${n} products into the empty catalogue.`);
    }
    ready = true;
    console.log("Connected to Postgres");
  } catch (error) {
    ready = false;
    console.error(`Postgres connection failed (${error.message}). Retrying in ${RETRY_MS / 1000}s.`);
    setTimeout(initDb, RETRY_MS);
  }
}
