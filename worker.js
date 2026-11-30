const { Pool } = require("pg");
const { createClient } = require("redis");

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    "postgres://postgres:secret@localhost:5432/shortener",
});
const redis = createClient({
  url: process.env.REDIS_URL || "redis://localhost:6379",
});
redis.on("error", (err) => console.error("Redis error:", err.message));

const delay = Number(process.env.WORK_DELAY_MS || 0); // fake slowness, for experiments

async function main() {
  await redis.connect();
  console.log("Worker started");

  while (true) {
    const item = await redis.brPop("click_events", 0); // 0 = wait forever
    if (delay) await new Promise((r) => setTimeout(r, delay));
    await pool.query("UPDATE urls SET clicks = clicks + 1 WHERE code = $1", [
      item.element,
    ]);
  }
}

main().catch((err) => {
  console.error("Worker crashed:", err);
  process.exit(1); // restart policy brings it back
});
