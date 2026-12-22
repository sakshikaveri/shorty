# Shorty Frontend

The React and Vite frontend for Shorty. API calls use `/api`, which is proxied to
the Render backend during local development and rewritten by Vercel in
production.

## Local development

Requirements: Node.js 20 or newer and npm.

```sh
cd frontend
npm install
npm run dev
```

Open the URL printed by Vite, usually `http://localhost:5173`. The Vite dev
server forwards `/api/*` to `https://shorty-api-7mtm.onrender.com/*`.

## Production build

```sh
npm run build
npm run preview
```

The production files are written to `dist/`. `vercel.json` rewrites requests
matching `/api/:path*` to the Render API, so the browser only calls the
same-origin `/api/shorten` endpoint.

## Deploy to Vercel

1. Import the repository in Vercel.
2. Set the project Root Directory to `frontend`.
3. Use `npm install` as the install command and `npm run build` as the build
   command. Vercel detects the `dist` output from Vite.
4. Deploy. The included `vercel.json` proxies `/api/*` requests to the Render
   backend; no browser-side Render URL or CORS configuration is needed.