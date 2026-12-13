---
name: saews-frontend-quality
description: Use when implementing or reviewing SAEWS Next.js pages, data fetching, and accessible interactions.
---

# saews frontend quality

Keep route entry points in `apps/web/app`; defer large chart modules behind client-only boundaries. Fetch with the shared TanStack Query function and include context in keys. Use Radix dialogs and native controls for reliable keyboard support.

Run `npm.cmd --prefix apps/web run build` and the relevant Vitest and Playwright checks.
