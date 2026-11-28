const express = require("express");
const crypto = require("crypto");
const { Pool } = require("pg");

const app = express();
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

async function init() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS urls (
        code TEXT PRIMARY KEY,
        long_url TEXT NOT NULL
      )
    `);
  } catch (err) {
    if (err.code !== "23505") throw err; // someone else created it at the same instant, fine
  }
}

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

// READ
app.get("/:code", async (req, res) => {
  const result = await pool.query("SELECT long_url FROM urls WHERE code = $1", [
    req.params.code,
  ]);
  if (result.rows.length === 0) {
    return res.status(404).send("Link not found");
  }
  res.redirect(result.rows[0].long_url);
});

const PORT = process.env.PORT || 3000;
init().then(() => {
  app.listen(PORT, () => console.log(`Running on http://localhost:${PORT}`));
});
