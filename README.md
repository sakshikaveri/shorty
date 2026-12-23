# Shorty

### A URL Shortener Built for Speed

[![Node.js](https://img.shields.io/badge/Node.js-20-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Express](https://img.shields.io/badge/Express-5-000000?logo=express&logoColor=white)](https://expressjs.com/)
[![React](https://img.shields.io/badge/React-19-20232A?logo=react&logoColor=61DAFB)](https://react.dev/)
[![Vite](https://img.shields.io/badge/Vite-646CFF?logo=vite&logoColor=white)](https://vite.dev/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![Redis](https://img.shields.io/badge/Redis-DC382D?logo=redis&logoColor=white)](https://redis.io/)
[![Docker](https://img.shields.io/badge/Docker-2496ED?logo=docker&logoColor=white)](https://www.docker.com/)
[![GitHub Actions](https://img.shields.io/badge/GitHub_Actions-2088FF?logo=githubactions&logoColor=white)](https://github.com/features/actions)
[![Vercel](https://img.shields.io/badge/Vercel-000000?logo=vercel&logoColor=white)](https://vercel.com/)
[![Render](https://img.shields.io/badge/Render-46E3B7?logo=render&logoColor=white)](https://render.com/)

[Live demo](https://shorty-frontend-one.vercel.app) · [Source repository](https://github.com/sakshikaveri/shorty) · [Deployment guide](./DEPLOYMENT.md)

Shorty converts long URLs into shareable short links, resolves redirects through a Redis-backed cache, and records redirect activity without putting database writes directly in the redirect hot path.

The implementation emphasizes clear service boundaries: persistent URL and click data in PostgreSQL, one-hour URL caching and a Redis click-event queue, and a background worker that updates analytics asynchronously.

## 🎬 Project Demo

![Shorty Demo](./assets/shorty-demo.gif)

## Architecture

```mermaid
flowchart LR
  Browser[Browser] --> Frontend[React + Vite<br/>Vercel]
  Frontend -->|/api/*| Rewrite[Vercel API rewrite]
  Rewrite --> API[Express API<br/>node index.js]

  subgraph Render[Render Web Service]
    Supervisor[render-supervisor.js]
    Supervisor --> API
    Supervisor --> Worker[Background worker<br/>node worker.js]
  end

  API -->|INSERT / SELECT| PostgreSQL[(PostgreSQL<br/>URL records + clicks)]
  API -->|GET / SET cache<br/>LPUSH click_events| Redis[(Redis / Valkey<br/>URL cache + click queue)]
  Redis -->|BRPOP click_events| Worker
  Worker -->|UPDATE clicks| PostgreSQL
```

### URL redirection

1. The client requests `GET /<code>`.
2. The Express API checks `url:<code>` in Redis.
3. On a hit, it returns the cached redirect immediately.
4. On a miss or Redis read failure, it fetches `long_url` from PostgreSQL.
5. A successful database lookup is cached in Redis with an EX value of 3600 seconds.

### Click analytics

1. A cache hit or database-backed redirect queues the short code in Redis under `click_events`.
2. The background worker consumes the queue with `BRPOP` and increments the matching PostgreSQL `clicks` value.
3. The `/stats/:code` endpoint reads the current persisted record directly from PostgreSQL.

This keeps redirect handling responsive while accepting that click totals may briefly lag behind redirects.

### Local Docker topology

```mermaid
flowchart LR
  Client[Client :8080] --> Nginx[Nginx]
  Nginx --> App1[Express app1]
  Nginx --> App2[Express app2]
  App1 --> PostgreSQL[PostgreSQL]
  App2 --> PostgreSQL
  App1 --> Redis[Redis]
  App2 --> Redis
  Redis --> Worker[Worker]
  Worker --> PostgreSQL
```

Nginx and two Express containers are part of the local Docker Compose setup. The documented deployed Render topology uses a single Render Web Service container supervised by `render-supervisor.js`.

## Engineering Highlights

- **Redis cache:** Redirect mappings are cached under `url:<code>` for one hour, reducing PostgreSQL reads for repeated redirects.
- **Asynchronous analytics:** Redirect requests enqueue a short code; the worker performs the PostgreSQL click update outside the redirect request path.
- **Separated concerns:** Redirect resolution and persistent statistics are kept apart, with Redis as the queue and cache boundary.
- **Persistent data:** PostgreSQL stores the short code, original URL and click count in the `urls` table.
- **Dependency health:** `GET /health` executes `SELECT 1` and `redis.ping()` and returns 503 if either dependency is unavailable.
- **Process supervision:** The Render supervisor starts the API and worker together, forwards termination signals, and stops the container when a child exits unexpectedly.
- **Docker deployment:** The Dockerfile provides a repeatable Node 20 Alpine image while local Compose retains separate app containers and Nginx.
- **CI/CD:** GitHub Actions runs tests and, for pushes to `main`, publishes lowercased GHCR images tagged with the commit SHA and `latest`.

## Tech Stack

| Area | Technologies |
| --- | --- |
| Frontend | React 19, Vite, plain CSS |
| Backend | Node.js 20, Express 5 |
| Database | PostgreSQL 16 |
| Cache and queue | Redis 7, Redis lists |
| Local infrastructure | Docker, Docker Compose, Nginx |
| Deployment | Vercel, Render, GitHub Container Registry |
| Testing and CI/CD | Jest, Supertest, GitHub Actions |

## Features

- Create HTTP or HTTPS short links.
- Generate random base64url short codes with duplicate-key retry handling.
- Redirect through Redis cache or PostgreSQL fallback.
- Queue and process click events asynchronously.
- Retrieve URL and click statistics through the API.
- Check PostgreSQL and Redis availability through a health endpoint.
- Run two Express containers behind Nginx locally for the Compose topology.
- Build and publish versioned Docker images from `main` through GitHub Actions.

## Local Setup

### Prerequisites

- Node.js 20
- npm
- Docker with Docker Compose
- PostgreSQL and Redis only if running the backend outside Compose

### Run the full local stack

```bash
git clone https://github.com/sakshikaveri/shorty.git
cd shorty
npm ci
docker compose up --build
```

The local application is available at `http://localhost:8080`.

The Compose stack provides PostgreSQL, Redis, `app1`, `app2`, `worker`, and Nginx. It configures test-independent runtime URLs inside Compose; do not add real secrets to the repository.

### Run the frontend separately

```bash
cd frontend
npm install
npm run dev
```

Vite proxies `/api/*` to the deployed Render backend. The local proxy target is configured in `frontend/vite.config.js`.

### Run backend tests

The Jest suite refuses to run unless `DATABASE_URL` ends in `_test`.

```bash
DATABASE_URL="postgresql://<user>:<password>@<host>:5432/shortener_test" \
REDIS_URL="redis://<host>:6379" \
npm test -- --runInBand
```

GitHub Actions provides the test database and Redis through service containers and supplies the test URLs in `.github/workflows/tests.yml`.

## Deployment

The deployed system uses:

- Vercel for the React frontend.
- Render for the Dockerized Express API and worker supervisor container.
- Render PostgreSQL for persistent URL and click data.
- Render Key Value for Redis-compatible caching and click events.
- GitHub Actions and GHCR for testing and image publication.

The Vercel project uses `frontend/` as its root directory and rewrites `/api/:path*` to the Render backend. Full configuration and verification details are in [DEPLOYMENT.md](./DEPLOYMENT.md).

## API

| Method | Endpoint | Purpose | Parameters |
| --- | --- | --- | --- |
| `GET` | `/health` | Check PostgreSQL and Redis | None |
| `POST` | `/shorten` | Create a short URL | JSON body: `{"url":"https://example.com"}` |
| `GET` | `/stats/:code` | Read URL and click statistics | Path parameter: `code` |
| `GET` | `/:code` | Resolve and redirect to the original URL | Path parameter: `code` |

`POST /shorten` success response:

```json
{
  "short_url": "https://<render-host>/<code>"
}
```

Unknown or missing links use the status codes and plain JSON behavior implemented in `index.js`.

## Engineering Notes

The original Docker Compose design preserved useful operational properties: app containers share PostgreSQL and Redis, Nginx distributes redirects between them, and Redis cache misses can fall back to PostgreSQL. The Render topology adds process supervision because the API and worker run in one container.

The current queue implementation uses `BRPOP`, which removes an event before its PostgreSQL update. A worker crash between those operations can lose a click event. The project has safeguards for graceful shutdown, but not transactional queue acknowledgment or retry delivery yet.

## Future Improvements

- Add acknowledgment, requeue, or retry handling for click events.
- Improve worker crash recovery and queue observability.
- Add rate limiting for link creation and redirect endpoints.
- Add optional link expiration and URL lifecycle management.
- Add authentication and user-specific URL management.
- Add richer click analytics with timestamps and aggregation.
- Add database migration tooling instead of startup table creation.

## Repository Layout

```text
.
├── frontend/                 # React + Vite application
├── index.js                  # Express API
├── worker.js                 # Redis click-event worker
├── render-supervisor.js      # Combined Render process supervisor
├── Dockerfile                # Node API container image
├── docker-compose.yml        # Local app, database, Redis and Nginx topology
├── nginx.conf                # Local reverse-proxy configuration
├── index.test.js             # URL shortener integration tests
├── index.lifecycle.test.js   # API lifecycle tests
├── worker.lifecycle.test.js  # Worker lifecycle tests
├── render-supervisor.test.js # Supervisor tests
├── health.test.js            # Isolated health endpoint tests
├── DEPLOYMENT.md             # Detailed deployment guide
└── assets/                   # Public README media
