// Creates the tables and inserts the original catalogue into an EMPTY
// products table. The server also does this on start-up, so running this
// by hand is optional.
// Usage: DATABASE_URL=... JWT_SECRET=... npm run seed
import { pool, seedIfEmpty } from "./lib/db.js";
import { SCHEMA } from "./lib/schema.js";

await pool.query(SCHEMA);
const n = await seedIfEmpty();
console.log(n ? `Inserted ${n} products.` : "Products table already has items; nothing inserted.");
await pool.end();
