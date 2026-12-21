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

async function closeRedisClient(client) {
  if (!client.isOpen) return;
  try {
    await client.quit();
  } catch {
    client.destroy();
  }
}

async function runWorker({
  redisClient = redis,
  poolClient = pool,
  processObject = process,
  workDelayMs = delay,
  blockTimeoutSeconds = 1,
  sleep = (milliseconds) =>
    new Promise((resolve) => setTimeout(resolve, milliseconds)),
  logger = console,
} = {}) {
  let stopping = false;
  let cleanupPromise;

  const onSignal = () => {
    stopping = true;
  };
  processObject.on("SIGTERM", onSignal);
  processObject.on("SIGINT", onSignal);

  function cleanup() {
    if (!cleanupPromise) {
      cleanupPromise = (async () => {
        const results = await Promise.allSettled([
          closeRedisClient(redisClient),
          poolClient.end(),
        ]);
        for (const result of results) {
          if (result.status === "rejected") {
            logger.error("Worker dependency shutdown failed:", result.reason);
          }
        }
      })();
    }
    return cleanupPromise;
  }

  try {
    await redisClient.connect();
    logger.log("Worker started");

    while (!stopping) {
      const item = await redisClient.brPop(
        "click_events",
        blockTimeoutSeconds,
      );
      if (!item) continue;
      if (workDelayMs) await sleep(workDelayMs);
      await poolClient.query("UPDATE urls SET clicks = clicks + 1 WHERE code = $1", [
        item.element,
      ]);
    }
  } finally {
    processObject.removeListener("SIGTERM", onSignal);
    processObject.removeListener("SIGINT", onSignal);
    await cleanup();
  }
}

if (require.main === module) {
  runWorker().catch((error) => {
    console.error("Worker crashed:", error);
    process.exitCode = 1;
  });
}

module.exports = { runWorker };
