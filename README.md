# nextjs-boilerplate

Next.js (App Router, React 19, TypeScript, Tailwind CSS 4) frontend template for an `action-call@1` Django backend.

## Requirements

- Node.js `>=24.19.0`
- npm `>=11.17.0`

## Commands

Run `npm ci` first to install locked dependencies.

| Command | Purpose |
|---|---|
| `npm run dev` | Starts Next.js dev server on `127.0.0.1:$PORT` and forwards `/api/*` to `BACKEND_ORIGIN` |
| `npm run lint` | Runs ESLint (`eslint .`) |
| `npm run typecheck` | Runs TypeScript check (`tsc --noEmit`) |
| `npm test` | Runs Vitest unit tests (`vitest run`) |
| `npm run build` | Builds the static export into `out/` (`output: "export"`) |
| `npm start` | Serves `out/` on `0.0.0.0:$PORT` with `GET /healthz` (`node server.mjs`) |
| `npm run e2e` | Runs Playwright smoke tests with the API mocked in the browser (`npx playwright install chromium` once) |

CI runs `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, and `npm run e2e`.

`npm test` includes `src/lib/operationLists.test.ts`, which runs the checker in `src/lib/operationLists.ts`. It fails when a client function in `src/lib/` calls an operation, or `_call` sends actions to a route, that the contract in `docs/contracts/` does not declare or that `e2e/mock/install.ts` does not answer, when nothing references a client function, and when it cannot read one of those lists. A project whose contract lives elsewhere points `CONTRACT_DIRECTORY` in `src/lib/operationLists.ts` at it.

## Environment

The browser bundle holds no per-environment secrets or backend URLs. Two Node-side variables exist.

| Variable | Meaning | Default |
|---|---|---|
| `BACKEND_ORIGIN` | Backend origin that `next dev` forwards `/api/*` to | `http://127.0.0.1:8000` |
| `PORT` | Port that `next dev`, the server of `npm run e2e` and `server.mjs` (and the container image) listen on | `3000` |

In development, `next dev` forwards `/api/*` to Django's default `runserver` address (`http://127.0.0.1:8000`). The Django backend's development settings must include `http://localhost:3000` and `http://127.0.0.1:3000` in `CSRF_TRUSTED_ORIGINS` so CSRF-protected `POST` calls from the dev server are accepted. On another `PORT`, list the origins with that port instead.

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
| `src/lib/` | Single API transport (`api.ts`), error wording, permissions, session, storage, pagination, formatting, navigation, and unit tests |
| `e2e/` | Playwright smoke specs and browser-side API mock |
| `docs/contexts/uiux-context.md` | UI/UX context template filled with stack defaults |
| `docs/contracts/api.md` | Contract of the paired backend's actions and routes |
| `server.mjs` | Zero-dependency production static server with `GET /healthz`, HTML security headers, and `SIGTERM` shutdown |
| `Dockerfile` | Multi-stage build producing static files served by `server.mjs` |
