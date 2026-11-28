const express = require("express");
const crypto = require("crypto");

const app = express();
app.use(express.json());

const links = {}; // our "database": { code: longUrl }

// WRITE: create a short link
app.post("/shorten", (req, res) => {
  const longUrl = req.body.url;
  const code = crypto.randomBytes(4).toString("base64url");
  links[code] = longUrl;
  res.json({ short_url: `http://localhost:3000/${code}` });
});

// READ: follow a short link
app.get("/:code", (req, res) => {
  const longUrl = links[req.params.code];
  if (!longUrl) {
    return res.status(404).send("Link not found");
  }
  res.redirect(longUrl);
});

app.listen(3000, () => console.log("Running on http://localhost:3000"));
