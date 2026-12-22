import { useState } from "react";

function App() {
  const [longUrl, setLongUrl] = useState("");
  const [shortUrl, setShortUrl] = useState("");
  const [status, setStatus] = useState("idle");
  const [message, setMessage] = useState("");
  const [copied, setCopied] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setShortUrl("");
    setMessage("");
    setCopied(false);

    let parsedUrl;
    try {
      parsedUrl = new URL(longUrl.trim());
    } catch {
      setStatus("error");
      setMessage("Enter a valid URL to continue.");
      return;
    }

    if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
      setStatus("error");
      setMessage("Only HTTP and HTTPS links can be shortened.");
      return;
    }

    setStatus("loading");
    try {
      const response = await fetch("/api/shorten", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: parsedUrl.href }),
      });
      const payload = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(payload.error || "The link could not be shortened.");
      }
      if (typeof payload.short_url !== "string") {
        throw new Error("The server returned an invalid response.");
      }

      setShortUrl(payload.short_url);
      setStatus("success");
      setMessage("Your short link is ready.");
    } catch (error) {
      setStatus("error");
      setMessage(
        error instanceof TypeError
          ? "Couldn't reach Shorty. Please try again."
          : error.message,
      );
    }
  }

  async function copyShortUrl() {
    try {
      await navigator.clipboard.writeText(shortUrl);
      setCopied(true);
      setMessage("Link copied to clipboard.");
    } catch {
      setCopied(false);
      setMessage("Clipboard access is unavailable in this browser.");
    }
  }

  const isLoading = status === "loading";

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Shorty home">
          <span className="brand-mark" aria-hidden="true">
            <span />
            <span />
          </span>
          <span>Shorty</span>
        </a>
        <div className="topbar-meta">
          <span className="status-dot" />
          <span>LINK STUDIO</span>
          <span className="meta-divider" />
          <span className="edition">01 / 01</span>
        </div>
      </header>

      <main className="main-layout">
        <section className="composer" aria-labelledby="page-title">
          <p className="eyebrow"><span>01</span> NEW SHORT LINK</p>
          <h1 id="page-title">
            Make a long link
            <br />
            <span>feel lighter.</span>
          </h1>
          <p className="lede">A neat little link, ready to go wherever you do.</p>

          <form className="shorten-form" onSubmit={handleSubmit}>
            <label htmlFor="long-url">Destination URL</label>
            <div className={`input-wrap ${status === "error" ? "has-error" : ""}`}>
              <span className="input-prefix" aria-hidden="true">↗</span>
              <input
                id="long-url"
                type="url"
                inputMode="url"
                autoComplete="url"
                placeholder="https://example.com/your-long-link"
                value={longUrl}
                onChange={(event) => {
                  setLongUrl(event.target.value);
                  if (status === "error") {
                    setStatus("idle");
                    setMessage("");
                  }
                }}
                required
                aria-describedby={message ? "form-message" : undefined}
              />
            </div>
            <button className="submit-button" type="submit" disabled={isLoading}>
              {isLoading ? (
                <>
                  <span className="spinner" aria-hidden="true" />
                  Making your link
                </>
              ) : (
                <>
                  Shorten URL
                  <span className="button-arrow" aria-hidden="true">↗</span>
                </>
              )}
            </button>
          </form>

          {message && (
            <p
              id="form-message"
              className={`message ${status === "error" ? "message-error" : "message-success"}`}
              role={status === "error" ? "alert" : "status"}
            >
              <span className="message-icon" aria-hidden="true">
                {status === "error" ? "!" : "✓"}
              </span>
              {message}
            </p>
          )}
        </section>

        <aside className="result-column" aria-label="Short link result">
          <div className="route-art" aria-hidden="true">
            <div className="art-topline">
              <span>LINK / 001</span>
              <span className="art-signal"><i /><i /><i /></span>
            </div>
            <div className="route-diagram">
              <div className="route-node route-node-large">
                <span className="node-glyph">↗</span>
                <span className="node-label">LONG URL</span>
                <span className="node-line" />
              </div>
              <div className="route-path">
                <span className="path-stem" />
                <span className="path-joint" />
                <span className="path-line" />
                <span className="path-arrow">›</span>
              </div>
              <div className="route-node route-node-small">
                <span className="node-glyph">S</span>
                <span className="node-label">SHORTY</span>
                <span className="node-line node-line-short" />
              </div>
            </div>
            <div className="art-footer">
              <span>LESS LINK.</span>
              <span>MORE ROOM.</span>
              <span className="art-index">S—01</span>
            </div>
          </div>

          <div className={`result-panel ${shortUrl ? "result-ready" : ""}`}>
            <div className="result-heading">
              <span className="eyebrow"><span>02</span> YOUR SHORT LINK</span>
              <span className="result-mark" aria-hidden="true">↘</span>
            </div>
            {shortUrl ? (
              <>
                <a className="short-url" href={shortUrl} target="_blank" rel="noreferrer">
                  {shortUrl}
                </a>
                <button className="copy-button" type="button" onClick={copyShortUrl}>
                  <span className="copy-icon" aria-hidden="true">{copied ? "✓" : "▢"}</span>
                  {copied ? "Copied" : "Copy link"}
                </button>
              </>
            ) : (
              <p className="result-empty">Your new link will land here.</p>
            )}
          </div>
        </aside>
      </main>

      <footer className="page-footer">
        <span>SHORTY <span className="footer-separator">/</span> URL STUDIO</span>
        <span>MAKE IT SHORT. SEND IT FAR.</span>
      </footer>
    </div>
  );
}

export default App;