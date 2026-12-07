# UI/UX Context

Project UI/UX source of truth for the frontend. Template defaults are filled from code; replace `TBD` entries with project-specific answers before building feature screens.

## 1. Product and domain

- **Q: What does this product do, in one or two sentences?**
  > TBD

- **Q: What kind of app is it?**
  > Business web application backed by a Django action-call API (inferred, confirm).

- **Q: What are the top 3 tasks a user comes here to complete?**
  > TBD

## 2. Audience and stakes

- **Q: Who are the primary users?**
  > Signed-in members assigned to one or more customer accounts (`src/lib/api.ts`, `MeResponse`). Further role details: TBD.

- **Q: What are the stakes of a mistake on this interface?**
  > TBD

## 3. Scope

- **Q: What is IN scope?**
  > TBD

- **Q: What is explicitly OUT of scope?**
  > TBD

- **Q: Are there hard deadlines or phases that affect what to build now versus later?**
  > TBD

## 4. Platforms and devices

- **Q: Which platforms must be supported?**
  > Desktop first, usable on mobile (inferred, confirm).

- **Q: Minimum viewport, the smallest device to support?**
  > 320 px wide (default, confirm).

- **Q: Browser support requirements?**
  > The last 2 versions of evergreen browsers (default, confirm).

## 5. Tech stack and tokens

- **Q: Framework and styling approach?**
  > Next.js 16 App Router, React 19, TypeScript (`package.json`). Styling foundation: `Tailwind CSS 4 with tokens` (`tailwindcss` and `@tailwindcss/postcss` in `package.json`, `postcss.config.mjs`, `src/app/globals.css`).

- **Q: WHERE are the design tokens defined?**
  > `src/app/globals.css` (`@theme` semantic tokens for `background`, `foreground`, `muted`, `primary`, `info`, `success`, `warning`, `danger`, with dark-scheme overrides under `@layer base`).

- **Q: Is there a connected, authoritative design?**
  > None yet (TBD).

- **Q: Component library or design system in use?**
  > None (plain React and Tailwind CSS 4). Shared components under `src/components/`: `Shell`, `Button`, `Notice`, `EmptyState`, `LoadingRegion`.

- **Q: Icon set?**
  > None in use.

- **Q: Existing components or patterns to reuse rather than recreate?**
  > `Shell` (header, navigation, customer picker, sign-out), `SignIn` (`src/screens/signIn/SignIn.tsx`), `useSession` (`src/hooks/useSession.tsx`), `useCan` (`src/hooks/useCan.ts`), `apiFetch`, `_call`, `ApiError` (`src/lib/api.ts`), `userMessage`, `loginErrorMessage`, `permissionMessage` (`src/lib/errorMessage.ts`), `Button`, `Notice`, `EmptyState`, `LoadingRegion`, and the error boundaries `src/app/error.tsx` and `src/app/global-error.tsx`.

## 6. Accessibility and compliance

- **Q: Accessibility target?**
  > WCAG 2.1 AA (default, confirm).

- **Q: Anything about the audience or environment that should raise contrast above the baseline?**
  > TBD

- **Q: Any assistive-technology or audit requirements?**
  > TBD

- **Q: Legal or consent obligations the UI must satisfy?**
  > TBD

## 7. Content, language and identity

- **Q: Languages and localization?**
  > English default in template; confirm project language requirements (TBD).

- **Q: Tone and voice for UI copy?**
  > Terse and neutral (default, confirm).

- **Q: Visual identity constraints beyond tokens?**
  > Supports both light and dark schemes through `prefers-color-scheme` tokens in `src/app/globals.css`.

- **Q: Named visual style direction?**
  > Modern-quiet (default, confirm).

## 8. Project-specific UX rules

  > **Your rules:**
  > - A member without write permission on the active account is never offered a write control without a read-only gate (`src/lib/permissions.ts`, `src/hooks/useCan.ts`).
  > - Failed submits keep the user's entered input (`src/screens/signIn/SignIn.tsx`).
  > - Switching customer account reloads the page so no previous customer's state remains on screen (`src/components/Shell.tsx`).

## 9. Constraints and non-functional needs

- **Q: Performance, SEO or bundle-size constraints that affect UI choices?**
  > Production builds use Next.js static export (`output: "export"` in `next.config.ts`), served behind a single origin alongside the Django `/api/*` service.

- **Q: Anything else the builder should know before generating UI for this project?**
  > TBD

## 10. Open questions and assumptions

- **Q: What is still undecided?**
  > Product domain, target users, top tasks, visual identity, and localization (all marked TBD above).

- **Q: Assumptions we are proceeding on until told otherwise?**
  > Single-origin session cookie plus CSRF authentication via `GET /api/v1/me`, `POST /api/v1/login`, and `POST /api/v1/logout`, with `X-Customer-Id` scoping every action call.
