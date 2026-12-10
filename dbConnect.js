import mongoose from "mongoose";
import config from "./lib/config.js";

// Fail fast instead of queueing queries for 10s when the database is down;
// routes answer 503 via the `requireDb` middleware in index.js.
mongoose.set("bufferCommands", false);

const RETRY_MS = 15000;

async function connect() {
  try {
    await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 10000 });
    console.log("Connected to MongoDB");
  } catch (error) {
    console.error(
      `MongoDB connection failed (${error.message}). Retrying in ${RETRY_MS / 1000}s.`
    );
    setTimeout(connect, RETRY_MS);
  }
}

connect();

export const dbReady = () => mongoose.connection.readyState === 1;
