// Central runtime configuration. All secrets come from environment variables;
// nothing sensitive is committed to the repository.
const config = {
  port: Number(process.env.PORT) || 5000,
  databaseUrl: process.env.DATABASE_URL,
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || "1d",
  // Fill an empty catalogue with the original 20 products on first start.
  seedOnEmpty: process.env.SEED_ON_EMPTY !== "false",
};

const missing = [];
if (!config.databaseUrl) missing.push("DATABASE_URL");
if (!config.jwtSecret) missing.push("JWT_SECRET");
if (missing.length) {
  console.error(
    `Missing required environment variable(s): ${missing.join(", ")}. ` +
      "See .env.example."
  );
  process.exit(1);
}

export default config;
