# Shorty Deployment

This document describes the deployment setup represented by the current repository. Replace placeholders with values copied from the Render dashboard; never place real credentials in Git.

## Deployment Overview

Shorty uses these deployment components:

- **Frontend:** React and Vite application in `frontend/`, hosted on Vercel.
- **Backend:** Node.js and Express application in `index.js`, deployed on Render as a Docker Web Service.
- **Worker:** `worker.js`, running in the same Render Web Service container as the API for the current single-container deployment.
- **PostgreSQL:** Render PostgreSQL stores URL records and asynchronous click counts.
- **Redis:** Render Key Value stores URL cache entries and the `click_events` Redis list.
- **Container registry:** GitHub Actions builds and publishes the Docker image to GitHub Container Registry at `ghcr.io/sakshikaveri/shorty`.

The deployed frontend calls same-origin `/api/*` URLs. Vercel rewrites these requests to the public Render backend URL.

## Backend Deployment

### Build and publish

`.github/workflows/tests.yml` defines two jobs:

1. `test` runs the Jest tests with PostgreSQL 16 and Redis 7 service containers.
2. `publish` runs only after `test` succeeds and only for a push to `main`.

The publish job logs in to `ghcr.io` using `GITHUB_TOKEN`, builds the repository Dockerfile, and pushes two tags:

- `ghcr.io/sakshikaveri/shorty:<commit-sha>`
- `ghcr.io/sakshikaveri/shorty:latest`

The image name is lowercased by the workflow. The commit tag is the full Git commit SHA available from GitHub Actions or GitHub.

### Render Docker image configuration

The Dockerfile uses Node 20 Alpine and defaults to:

```dockerfile
CMD ["node", "index.js"]
```

For the single-container Render deployment, configure the Render Web Service Docker Start Command as:

```text
node render-supervisor.js
```

`render-supervisor.js` starts both of these processes using the current Node executable:

```text
node index.js
node worker.js
```

The Dockerfile default must remain `node index.js`. `render-supervisor.js` is an intentional Render Start Command override and does not replace or alter the Dockerfile default.

The current Render deployment uses a pinned commit-SHA image tag. For example:

```text
ghcr.io/sakshikaveri/shorty:c3f48767b2718b4b4243ad5b163bf9b28836d866
```

Replace `c3f48767b2718b4b4243ad5b163bf9b28836d866` with the SHA of the image you intend to deploy. A commit-SHA tag identifies one reproducible image version and does not change when a new commit is published.

`latest` is an optional alternative:

```text
ghcr.io/sakshikaveri/shorty:latest
```

The `latest` tag moves when a new image is published and is not pinned to a specific commit. It is convenient for continuing deployments, but it is less reproducible than a commit-SHA tag.

## Environment Variables

Configure these variables on the Render Web Service and copy values from the connected Render data services where applicable.

| Variable | Required | Source and use |
| --- | --- | --- |
| `DATABASE_URL` | Yes | Configure manually with the Render PostgreSQL internal connection URL for Render-to-Render traffic. Used by `index.js` and `worker.js` for PostgreSQL connections. |
| `REDIS_URL` | Yes | Configure manually with the Redis-compatible Render Key Value connection URL. Used by `index.js` and `worker.js`. |
| `NODE_ENV` | No | Not currently read by application code. Render or the service configuration may set or manage it, but it is not required for this repository. |
| `APP_NAME` | No | Configure manually if a value for the `X-Served-By` response header is desired. It defaults to `local` in the application. |

Additional variables already present in the codebase:

| Variable | Required | Source and use |
| --- | --- | --- |
| `PORT` | Render supplies on a Web Service | The API defaults to `3000` if it is not set. Do not hardcode the Render port. |
| `WORK_DELAY_MS` | No | Optional worker delay in milliseconds. The worker defaults to `0`. It is mainly useful for experiments or the local Compose setup. |

Do not commit database passwords, Redis credentials, registry credentials, or private connection URLs. GitHub Actions receives its registry password from `${{ secrets.GITHUB_TOKEN }}` and that secret must not be duplicated into repository files.

## Database and Redis Configuration

### PostgreSQL

Use Render's **Internal Database URL** for `DATABASE_URL` on the Render Web Service. This address is intended for communication between Render services and is not an address that should normally be used by a machine outside Render.

Use the **External Database URL** only for a local client or tool such as pgAdmin. The external address and credentials are provided by Render and must be stored as secrets outside Git.

A documented PostgreSQL URL format is:

```text
postgresql://<user>:<password>@<database-host>:<port>/<database-name>
```

Render may provide SSL parameters in the connection URL or require SSL for external connections. Keep the exact URL and SSL options supplied by Render rather than inventing a hostname or SSL configuration. The application uses `pg.Pool` with the `DATABASE_URL` connection string.

The application creates or verifies the `urls` table at startup:

```sql
CREATE TABLE IF NOT EXISTS urls (
  code TEXT PRIMARY KEY,
  long_url TEXT NOT NULL,
  clicks INTEGER NOT NULL DEFAULT 0
);
```

This repository does not include a separate migration system.

### Redis / Key Value

Set `REDIS_URL` to the Redis-compatible connection URL supplied by Render Key Value. Depending on the Render-provided URL, it may start with `redis://` or `rediss://`.

The API uses Redis for:

- Cached redirect lookups under keys such as `url:<code>` with a one-hour TTL.
- Click events in the `click_events` Redis list.

The API uses `LPUSH` to queue click events. The worker uses `BRPOP` with a one-second timeout to consume them.

## Frontend Deployment

### Vercel project setup

In Vercel:

1. Import the repository `sakshikaveri/shorty`.
2. Set the Project Root Directory to `frontend`.
3. Use `npm install` for the install command.
4. Use `npm run build` for the build command.
5. Configure Vite's `dist` output directory as the production output.

The frontend package defines:

```json
{
  "dev": "vite",
  "build": "vite build",
  "preview": "vite preview"
}
```

Local Vite development proxies `/api/*` to `https://shorty-api-7mtm.onrender.com/*`.

### Vercel API rewrite

`frontend/vercel.json` contains:

```json
{
  "rewrites": [
    {
      "source": "/api/:path*",
      "destination": "https://shorty-api-7mtm.onrender.com/:path*"
    }
  ]
}
```

This rewrites the browser request `/api/shorten` to `https://shorty-api-7mtm.onrender.com/shorten`. It prevents the browser frontend from calling the Render host directly and therefore avoids requiring a frontend CORS configuration.

## Verification

After deployment, verify each layer.

### Health endpoint

```text
GET https://<render-service-host>/health
```

Successful PostgreSQL and Redis checks return:

```json
{"status":"ok"}
```

Failure of either check returns HTTP 503:

```json
{"status":"unavailable"}
```

### URL creation

```bash
curl -X POST https://<render-service-host>/shorten \
  -H "Content-Type: application/json" \
  -d '{"url":"https://example.com"}'
```

Through the Vercel frontend, use:

```text
POST https://<vercel-domain>/api/shorten
```

A successful API response contains a short URL:

```json
{"short_url":"https://<render-service-host>/<code>"}
```

### Redirect

Open or request:

```text
https://<render-service-host>/<code>
```

The API should return an HTTP redirect to the stored original URL. It sets `X-Cache: HIT` after a Redis cache hit and `X-Cache: MISS` after a successful PostgreSQL lookup that is cached in Redis.

### Click tracking

After redirecting the short link, inspect statistics:

```text
GET https://<render-service-host>/stats/<code>
```

The response includes `code`, `long_url`, and `clicks`. Click totals can briefly lag because redirect requests queue a code for the worker and the worker updates PostgreSQL asynchronously.

For direct PostgreSQL verification in pgAdmin or another SQL client:

```sql
SELECT clicks
FROM urls
WHERE code = '<code>';
```

## Known Deployment Limitations

- **Render Free Web Service sleep:** The documented Free Web Service behavior spins down after a period of inactivity and must spin up again on the next request. The single-container API and worker stop while the service is asleep.
- **Free Key Value persistence:** The Render Free Key Value instance is in-memory and may lose cache entries and queued click events when it restarts or is replaced.
- **Single-container supervision:** `render-supervisor.js` runs `index.js` and `worker.js` together. An unexpected child exit stops the sibling and makes the container fail; this is safer than silently running only one process, but it is also not independent process scaling.
- **BRPOP click-event loss:** `BRPOP` removes a code from the Redis list before the PostgreSQL update. A worker crash between those operations can lose that click event.
- **Finite worker polling:** The worker uses a one-second `BRPOP` timeout, allowing graceful shutdown polling instead of a permanent blocking call.
- **Table initialization:** PostgreSQL table creation is performed in application startup code, not by a separate migration runner.
- **Free plan availability:** Free Render databases and services have provider-specific limits and maintenance behavior. The repository does not remove or mitigate provider shutdown, expiration, or restart limitations.
