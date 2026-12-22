# URL Shortener

A URL shortener I built to learn how backend systems scale. I started with one Node process and kept adding pieces whenever I hit a real problem: a shared database, a load balancer, a cache, and a background worker for click counts.

Built with Node.js, Express, PostgreSQL, Redis, Nginx and Docker Compose.

## How it's laid out

```
User -> Nginx (:8080) -> app1 / app2 -> PostgreSQL
                              |
                              +-> Redis (cache + click queue) -> worker -> PostgreSQL
```

- **Nginx** is the only thing exposed. It round-robins requests between the two app containers.
- **app1 / app2** are identical Express servers. They keep no state, so either one can answer any request.
- **PostgreSQL** stores the links. Data lives in a Docker volume so it survives restarts.
- **Redis** caches code -> URL lookups (1 hour TTL) and also holds the click queue.
- **worker** pulls click events off the queue and bumps the counter in Postgres.

## Architecture

The repository supports two deployment topologies: the local Docker Compose setup above and a deployed topology with a React frontend on Vercel and an Express API on Render.

### Render and Vercel deployment

```mermaid
flowchart LR
  User[Browser] --> Frontend[React + Vite frontend<br/>Hosted on Vercel]
  Frontend -->|POST /api/shorten| Rewrite[Vercel rewrite<br/>/api/* -> Render /*]
  Rewrite -->|Public HTTP requests| API

  subgraph Render[Render Web Service container]
    Supervisor[render-supervisor.js]
    Supervisor --> API[Express API<br/>node index.js]
    Supervisor --> Worker[Background worker<br/>node worker.js]
  end

  API -->|INSERT / SELECT| Postgres[(PostgreSQL<br/>URL records + click counts)]
  API -->|GET / SET<br/>LPUSH click_events| Redis[(Redis / Valkey<br/>URL cache + click queue)]
  Redis -->|BRPOP click_events| Worker
  Worker -->|UPDATE click count| Postgres
```

- **React + Vite frontend:** The frontend is in `frontend/` and calls same-origin `/api/shorten` instead of hardcoding the Render API URL in the browser.
- **Vercel rewrite:** `frontend/vercel.json` rewrites `/api/:path*` to `https://shorty-api-7mtm.onrender.com/:path*`, so the frontend can call `/api/shorten` and Vercel forwards it to the Express backend.
- **Express API:** `index.js` creates short codes, stores URLs, serves redirects and statistics, caches redirect lookups, and queues click events. It is the only process that handles public HTTP requests.
- **PostgreSQL:** The `urls` table stores the short `code`, original `long_url`, and an integer `clicks` value.
- **Redis/Valkey:** Redis caches `url:<code>` lookups for one hour and stores click events in the `click_events` list.
- **Background worker:** `worker.js` communicates with Redis and PostgreSQL internally. It polls `click_events` with `BRPOP` using a one-second timeout, then asynchronously increments the matching PostgreSQL row.
- **Render process supervision:** `render-supervisor.js` starts the API and worker together inside the same Render Web Service container.

### URL creation flow

1. The user enters an HTTP or HTTPS URL in the React frontend.
2. The frontend validates the protocol and sends `POST /api/shorten` with `{ "url": "..." }`.
3. Vercel rewrites the request to the Render backend as `POST /shorten`.
4. Express generates a random base64url code, retries after duplicate-key collisions, and inserts the code and original URL into PostgreSQL.
5. Express returns `{ "short_url": "https://.../<code>" }` to the frontend.

### URL redirection and click-tracking flow

1. A request to `GET /<code>` first checks Redis for `url:<code>`.
2. If Redis contains the original URL, the API redirects immediately and pushes the code onto `click_events`.
3. If Redis misses or Redis returns an error, the API queries PostgreSQL for the original URL.
4. On a successful database lookup, the API caches the URL in Redis for one hour and pushes the code onto `click_events`.
5. The worker polls `click_events` with `BRPOP` using a one-second timeout. It removes a code and increments `clicks` for that code in PostgreSQL.
6. `GET /stats/:code` reads `code`, `long_url`, and `clicks` directly from PostgreSQL, so click totals may briefly lag behind new redirects while the worker processes the queue.

BRPOP removes an event before the PostgreSQL update. If the worker crashes between those operations, that click event can be lost.

## Running it

You need Docker with Compose.

```bash
docker compose up --build
```

Then it's at http://localhost:8080.

```bash
# make a short link
curl -X POST http://localhost:8080/shorten \
  -H "Content-Type: application/json" \
  -d '{"url":"https://example.com"}'

# follow it (look at the X-Served-By and X-Cache headers)
curl -i http://localhost:8080/<code>

# click count
curl http://localhost:8080/stats/<code>
```

## Things I did on purpose

- Only http/https URLs are accepted, so something like `javascript:` can't be used as a redirect.
- All SQL uses placeholders instead of string building.
- If a random code collides with an existing one, the insert is retried with a new code (max 5 tries). Only the duplicate-key error is caught, anything else still fails loudly.
- Every Redis call is wrapped so that if Redis is down the app just falls back to Postgres. Slower, but not broken.
- Containers restart automatically, and the apps wait for the database healthcheck before starting.

## What I tried breaking

- Stopped app1 while sending requests: Nginx sent everything to app2, no failures.
- Stopped Redis: redirects still worked through the database, and the apps picked Redis back up when it returned.
- Took the whole stack down and back up: links were still there because of the volume.
- Ran ApacheBench with and without the cache. At 20 concurrent connections I got about 767 req/s without Redis and 663 with it. At 200 connections it was 597 vs 624. Basically no difference.

## Stuff I learned

**Race condition on startup.** When both apps started at the same time they both ran `CREATE TABLE IF NOT EXISTS`, one of them crashed with a duplicate key error, and then Nginx failed too because it couldn't resolve the dead container. I fixed it by catching that specific error. The current application creates or verifies the `urls` table with `CREATE TABLE IF NOT EXISTS` during startup; this project does not yet have a separate migration system.

**The cache didn't help here.** Looking up one row by primary key is already about as cheap as a query gets, and the VM's CPU was the real limit. A cache makes more sense for slow queries or a busy database. It also adds stale data problems, which is fine for links but not for something like an account balance.

**Click counting with a queue.** Updating the counter on every redirect would put a database write in the hot path. Instead the app pushes the code onto a Redis list and redirects right away, and the worker updates Postgres in the background. The trade-off is that counts can lag behind, and an event can be lost if the worker dies mid-job. That's fine for click stats but not for anything like payments.

## Ideas for later

- Read replicas for Postgres
- Prometheus + Grafana for metrics
- Real migrations instead of creating tables on startup
- A queue library with retries (BullMQ)
- More than one load balancer, since a single Nginx is its own single point of failure
- Move the DB password out of docker-compose.yml into a `.env` file
