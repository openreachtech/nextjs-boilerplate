# nextjs-boilerplate

Next.js (App Router, React 19, TypeScript, Tailwind CSS 4) frontend template for an `action-call@1` Django backend.

## Requirements

- Node.js `>=24.19.0`
- npm `>=11.17.0`

## Commands

Run `npm ci` first to install locked dependencies.

| Command | Purpose |
|---|---|
| `npm run dev` | Starts Next.js dev server on `127.0.0.1:3770` and forwards `/api/*` to `BACKEND_ORIGIN` |
| `npm run lint` | Runs ESLint (`eslint .`) |
| `npm run typecheck` | Runs TypeScript check (`tsc --noEmit`) |
| `npm test` | Runs Vitest unit tests (`vitest run`) |
| `npm run build` | Builds the static export into `out/` (`output: "export"`) |
| `npm start` | Serves `out/` on `0.0.0.0:$PORT` with `GET /healthz` (`node server.mjs`) |
| `npm run e2e` | Runs Playwright smoke tests with the API mocked in the browser (`npx playwright install chromium` once) |

CI runs `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build`.

## Environment

The browser bundle holds no per-environment secrets or backend URLs. Two Node-side variables exist.

| Variable | Meaning | Default |
|---|---|---|
| `BACKEND_ORIGIN` | Backend origin that `next dev` forwards `/api/*` to | `http://127.0.0.1:8770` |
| `PORT` | Port that `server.mjs` (and the container image) listens on | `3000` |

`npm run e2e` sets `BACKEND_ORIGIN` to `http://127.0.0.1:9`, where nothing listens, so any unmocked request fails loudly.

## Container

Build and run the multi-stage static export image locally:

```bash
docker build -t nextjs-app .
docker run --rm -p 8080:8080 -e PORT=8080 nextjs-app
```

`GET /healthz` answers HTTP `200` with no body.

## Layout

| Path | Holds |
|---|---|
| `src/app/` | App Router routes, `layout.tsx`, `globals.css`, `error.tsx`, `global-error.tsx`, `not-found.tsx` |
| `src/screens/` | Screen components (`signIn/`, `home/`) |
| `src/components/` | `Shell` and shared UI components (`Button`, `Notice`, `EmptyState`, `LoadingRegion`) |
| `src/hooks/` | Session and permission hooks (`useSession`, `useCan`) |
| `src/lib/` | Single API transport (`api.ts`), error wording, permissions, session, storage, navigation, and unit tests |
| `e2e/` | Playwright smoke specs and browser-side API mock |
| `docs/contexts/uiux-context.md` | UI/UX context template filled with stack defaults |
| `server.mjs` | Zero-dependency production static server with `GET /healthz` and `SIGTERM` shutdown |
| `Dockerfile` | Multi-stage build producing static files served by `server.mjs` |
