// Central runtime configuration. All secrets come from environment variables;
// nothing sensitive is committed to the repository.
const config = {
  port: Number(process.env.PORT) || 5000,
  mongoUri: process.env.MONGODB_URI,
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || "1d",
};

const missing = [];
if (!config.mongoUri) missing.push("MONGODB_URI");
if (!config.jwtSecret) missing.push("JWT_SECRET");
if (missing.length) {
  console.error(
    `Missing required environment variable(s): ${missing.join(", ")}. ` +
      "See .env.example."
  );
  process.exit(1);
}

export default config;
