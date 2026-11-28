const express = require("express");
const crypto = require("crypto");
const Database = require("better-sqlite3");

const app = express();
app.use(express.json());

const db = new Database("urls.db");
db.exec(`
  CREATE TABLE IF NOT EXISTS urls (
    code TEXT PRIMARY KEY,
    long_url TEXT NOT NULL
  )
`);

// WRITE: create a short link
app.post("/shorten", (req, res) => {
  const longUrl = req.body.url;

  // 1. Validate input
  let parsed;
  try {
    parsed = new URL(longUrl); // throws if it's not a real URL
  } catch {
    return res.status(400).json({ error: "Please send a valid url" });
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return res.status(400).json({ error: "Only http/https links allowed" });
  }

  // 2. Insert, retrying if the random code collides
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = crypto.randomBytes(1).toString("base64url");
    try {
      db.prepare("INSERT INTO urls (code, long_url) VALUES (?, ?)").run(
        code,
        longUrl,
      );
      return res.json({ short_url: `http://localhost:3000/${code}` });
    } catch (err) {
      if (err.code !== "SQLITE_CONSTRAINT_PRIMARYKEY") throw err; // real bug, don't hide it
      // otherwise: collision, loop and try a new code
    }
  }
  res.status(500).json({ error: "Could not generate a unique code" });
});

// READ: follow a short link
app.get("/:code", (req, res) => {
  const row = db
    .prepare("SELECT long_url FROM urls WHERE code = ?")
    .get(req.params.code);
  if (!row) {
    return res.status(404).send("Link not found");
  }
  res.redirect(row.long_url);
});

app.listen(3000, () => console.log("Running on http://localhost:3000"));
