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
  const code = crypto.randomBytes(4).toString("base64url");
  db.prepare("INSERT INTO urls (code, long_url) VALUES (?, ?)").run(
    code,
    longUrl,
  );
  res.json({ short_url: `http://localhost:3000/${code}` });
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
