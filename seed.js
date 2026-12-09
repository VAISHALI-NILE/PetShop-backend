// Inserts the original catalogue into an EMPTY products collection.
// Usage: MONGODB_URI=... JWT_SECRET=... npm run seed
import mongoose from "mongoose";
import config from "./lib/config.js";
import Product from "./models/products.js";
import { products } from "./seed-data.js";

await mongoose.connect(config.mongoUri);
const count = await Product.countDocuments();
if (count > 0) {
  console.log(`Products collection already has ${count} item(s); nothing inserted.`);
} else {
  await Product.insertMany(products);
  console.log(`Inserted ${products.length} products.`);
}
await mongoose.disconnect();
