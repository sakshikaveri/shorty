const express = require("express");
const crypto = require("crypto");
const { Pool } = require("pg");

const app = express();
app.set("trust proxy", 1);
app.use(express.json());

app.use((req, res, next) => {
  res.set("X-Served-By", process.env.APP_NAME || "local");
  next();
});

const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    "postgres://postgres:secret@localhost:5432/shortener",
});

const { createClient } = require("redis");

const redis = createClient({
  url: process.env.REDIS_URL || "redis://localhost:6379",
  disableOfflineQueue: true,
});
redis.on("error", (err) => console.error("Redis error:", err.message));

function recordClick(code) {
  // No await on purpose: we don't make the user wait for the queue
  redis.lPush("click_events", code).catch((err) => {
    console.error("Could not queue click:", err.message);
  });
}

async function init() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS urls (
        code TEXT PRIMARY KEY,
        long_url TEXT NOT NULL,
        clicks INTEGER NOT NULL DEFAULT 0
      )
    `);
  } catch (err) {
    if (err.code !== "23505") throw err; // someone else created it at the same instant, fine
  }
}

app.get("/health", async (req, res) => {
  try {
    await pool.query("SELECT 1");
    await redis.ping();
    res.json({ status: "ok" });
  } catch {
    res.status(503).json({ status: "unavailable" });
  }
});

// WRITE
app.post("/shorten", async (req, res) => {
  const longUrl = req.body.url;

  let parsed;
  try {
    parsed = new URL(longUrl);
  } catch {
    return res.status(400).json({ error: "Please send a valid url" });
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return res.status(400).json({ error: "Only http/https links allowed" });
  }

  for (let attempt = 0; attempt < 5; attempt++) {
    const code = crypto.randomBytes(4).toString("base64url");
    try {
      await pool.query("INSERT INTO urls (code, long_url) VALUES ($1, $2)", [
        code,
        longUrl,
      ]);
      return res.json({
        short_url: `${req.protocol}://${req.get("host")}/${code}`,
      });
    } catch (err) {
      if (err.code !== "23505") throw err; // 23505 = Postgres "duplicate key"
    }
  }
  res.status(500).json({ error: "Could not generate a unique code" });
});

app.get("/stats/:code", async (req, res) => {
  const r = await pool.query(
    "SELECT code, long_url, clicks FROM urls WHERE code = $1",
    [req.params.code],
  );
  if (r.rows.length === 0) return res.status(404).json({ error: "Not found" });
  res.json(r.rows[0]);
});

app.get("/:code", async (req, res) => {
  const code = req.params.code;
  const key = `url:${code}`;

  try {
    const cached = await redis.get(key);
    if (cached) {
      recordClick(code);
      res.set("X-Cache", "HIT");
      return res.redirect(cached);
    }
  } catch (err) {
    console.error("Cache read failed, falling back to DB:", err.message);
  }

  const result = await pool.query("SELECT long_url FROM urls WHERE code = $1", [
    code,
  ]);
  if (result.rows.length === 0) {
    return res.status(404).send("Link not found");
  }
  const longUrl = result.rows[0].long_url;

  try {
    await redis.set(key, longUrl, { EX: 3600 });
  } catch (err) {
    console.error("Cache write failed:", err.message);
  }

  recordClick(code);
  res.set("X-Cache", "MISS");
  res.redirect(longUrl);
});

const PORT = process.env.PORT || 3000;

function listenHttpServer(appInstance, port) {
  return new Promise((resolve, reject) => {
    let server;
    const onError = (error) => {
      server.removeListener("error", onError);
      reject(error);
    };
    server = appInstance.listen(port, () => {
      server.removeListener("error", onError);
      resolve(server);
    });
    server.once("error", onError);
  });
}

function closeHttpServer(server) {
  if (!server.listening) return Promise.resolve();
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

async function closeRedisClient(client) {
  if (!client.isOpen) return;
  try {
    await client.quit();
  } catch {
    client.destroy();
  }
}

async function startApi({
  appInstance = app,
  initializeDatabase = init,
  redisClient = redis,
  poolClient = pool,
  port = PORT,
  processObject = process,
  listenServer = listenHttpServer,
  logger = console,
} = {}) {
  let server;
  let startupPromise;
  let shutdownPromise;
  let stopping = false;

  function shutdown() {
    stopping = true;
    if (!shutdownPromise) {
      shutdownPromise = (async () => {
        if (startupPromise) await startupPromise.catch(() => {});

        if (server) {
          const currentServer = server;
          server = undefined;
          try {
            await closeHttpServer(currentServer);
          } catch (error) {
            logger.error("HTTP server shutdown failed:", error);
          }
        }

        const results = await Promise.allSettled([
          closeRedisClient(redisClient),
          poolClient.end(),
        ]);
        for (const result of results) {
          if (result.status === "rejected") {
            logger.error("API dependency shutdown failed:", result.reason);
          }
        }

        processObject.removeListener("SIGTERM", onSignal);
        processObject.removeListener("SIGINT", onSignal);
      })();
    }
    return shutdownPromise;
  }

  const onSignal = () => {
    void shutdown();
  };
  processObject.on("SIGTERM", onSignal);
  processObject.on("SIGINT", onSignal);

  startupPromise = (async () => {
    if (stopping) return;
    await initializeDatabase();
    if (stopping) return;
    await redisClient.connect();
    if (stopping) return;
    server = await listenServer(appInstance, port);
    logger.log(`Running on http://localhost:${port}`);
  })();

  try {
    await startupPromise;
    return {
      get server() {
        return server;
      },
      shutdown,
    };
  } catch (error) {
    await shutdown();
    throw error;
  }
}

if (require.main === module) {
  startApi().catch((error) => {
    console.error("API startup failed:", error);
    process.exitCode = 1;
  });
}

module.exports = app;
module.exports.app = app;
module.exports.pool = pool;
module.exports.redis = redis;
module.exports.init = init;
module.exports.startApi = startApi;
