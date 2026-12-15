import express from "express";
import cors from "cors";
import config from "./lib/config.js";
import { dbReady, initDb } from "./lib/db.js";
import userRoute from "./routes/userRoute.js";
import productRoute from "./routes/productRoute.js";
import orderRoute from "./routes/orderRoute.js";
import cartRoute from "./routes/cartRoute.js";
import newsletterRoute from "./routes/newsletterRoute.js";

initDb();

const app = express();

app.use(cors());
app.use(express.json({ limit: "100kb" }));
app.use(express.urlencoded({ extended: true }));

// Health check (used by Render and handy for debugging).
app.get("/", (req, res) => {
  res.json({ status: "ok", database: dbReady() ? "connected" : "unavailable" });
});

// Answer quickly with 503 instead of hanging when the database is down.
app.use((req, res, next) => {
  if (!dbReady()) {
    return res
      .status(503)
      .json({ message: "The store is temporarily unavailable. Please try again shortly." });
  }
  next();
});

app.use("/user", userRoute);
app.use("/product", productRoute);
app.use("/order", orderRoute);
app.use("/cart", cartRoute);
app.use("/newsletter", newsletterRoute);

app.use((req, res) => res.status(404).json({ message: "Not found" }));

// Malformed JSON and other unexpected errors.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = err.status || err.statusCode || 500;
  res.status(status).json({
    message: status === 400 ? "Invalid request body." : "Internal server error",
  });
});

app.listen(config.port, () => {
  console.log(`Server is running on port ${config.port}`);
});
