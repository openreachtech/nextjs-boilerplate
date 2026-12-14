# api

The contract of the paired backend, read by this frontend. A project replaces this file with the contract its plan pins, or points `CONTRACT_DIRECTORY` in `src/lib/operationLists.test.ts` at the directory that holds it.

## Envelope

`POST /api/v1/call` takes `{"action": "<name>", "arguments": {...}}` with the header `X-Customer-Id: <customer account id>`, and answers `{"ok": bool, "action": "<name>", "isError": bool, "result": ...}`.

- A handler failure is HTTP 200 with `isError: true` and `result` `{"error": "<code>", "message": "<sentence>"}`. A rejected argument is `{"error": "invalid_arguments", "fields": {"<field>": ["<sentence>"]}}`.
- A refusal of the request is HTTP 4xx with `{"detail": "<sentence>"}` and no envelope: 401 not signed in; 400 header missing or malformed, body malformed, unknown action; 403 not a member of the account, or write permission missing.
- No action reads an account, a user or a permission from its arguments.

## Actions

| action | kind | permission | arguments | result | errors |
| :-- | :-- | :-- | :-- | :-- | :-- |
| `list_items` | `query` | `read` | `limit` integer 1 to 100, optional, default 20; `offset` integer 0 to 1000000, optional, default 0 | `ListItemsResult`: `items` (list of `ItemSummary`, newest `created_at` first with `id` as the tie-breaker), `limit`, `offset`, `total` integers | `invalid_arguments`: a paging argument failed validation |

`ItemSummary`: `id` (int), `code` (str), `name` (str), `status` (str, `active` or `archived`), `created_at` (str, an ISO 8601 UTC instant).

## Routes

| method | path | request | response | caller |
| :-- | :-- | :-- | :-- | :-- |
| `GET` | `/api/healthz` | none | `{"ok": true}` | anyone, without signing in |
| `GET` | `/api/v1/me` | none | `MeResponse`: `user` (`id`, `username`, `email`), `customers` (each `id`, `name`, `can_write`), ordered by name. Sets the `csrftoken` cookie, on 401 too | a signed-in user. Not signed in: 401 `{"detail": "Sign in to continue."}` |
| `POST` | `/api/v1/login` | `username`, `password` | `MeResponse`, and a rotated `csrftoken` cookie. 400 with `fields` for an invalid payload, 401 for wrong credentials, 429 with `Retry-After` over the sign-in limit | anyone, with a valid CSRF token |
| `POST` | `/api/v1/call` | `action`, `arguments`, and the `X-Customer-Id` header | the envelope above | a signed-in member of the account, with a valid CSRF token |
| `POST` | `/api/v1/logout` | none | `{"ok": true}` | a signed-in user, with a valid CSRF token |
