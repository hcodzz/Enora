# Enora — Project Notes

## Goal
Solo hackathon web app helping social media creators know when to post, which reel styles work, who their audience is, and remember past advice and experiments.

## Fixed Stack & Updated Constraints
- **Framework**: Next.js (App Router) + TypeScript
- **Styling / UI**: Tailwind CSS + shadcn/ui
- **Charts**: Recharts
- **Database**: Supabase (Postgres), accessed **only** from server-side API routes (`SUPABASE_SERVICE_ROLE_KEY` never exposed to client)
- **LLM**: Groq via `groq-sdk` (`GROQ_API_KEY`), default model `llama-3.3-70b-versatile`, abstracted in `lib/llm.ts`
- **Long-Term Memory**: Hindsight via `@vectorize-io/hindsight-client` (`HINDSIGHT_URL`), one memory bank per creator (`"creator-demo"`), abstracted in `lib/memory.ts`
- **Auth**: Single demo creator (no login/auth)
- **Deployment**: Vercel (Next.js API routes only, no separate backend)

## Screens (Strictly 4)
1. **Dashboard** (`/`): best-time heatmap (7 days × 24 hours), winning styles chart, last 7/30 days summary, fatigue detection (formats declining over 4 weeks).
2. **Audience** (`/audience`): top locations, age groups, active hours, top repeated questions from comments.
3. **Post-mortem** (`/post-mortem`): click any post to get an AI explanation of why it over/under-performed vs the creator's baseline.
4. **Memory Chat + Experiment Journal** (`/memory`): tool-using chat assistant that remembers past advice, goals, and experiments, with a visible **Memory** panel.

## Database Tables (8 tables)
- `creators`
- `posts`
- `post_metrics`
- `post_tags`
- `audience_snapshots`
- `comments`
- `experiments`
- `chat_messages`

*(Note: `memory_notes` was removed per updated constraints; long-term memory is stored in Hindsight bank `"creator-demo"`.)*

## Approved Plan Adjustments
1. `scripts/seed.ts` (run via `npx tsx scripts/seed.ts`) generates Supabase demo data programmatically with tunable planted patterns.
2. `scripts/seed-memory.ts` retains ~8 past experiences and results into Hindsight bank `"creator-demo"`.
3. `/api/dashboard` includes fatigue detection (formats declining over 4 weeks).

## Progress Log
- **Task 1 (Completed — Setup & Schema)**:
  - Initialized Next.js 16.5.2 (App Router, TypeScript, Tailwind CSS v4) directly in `D:\sme`.
  - Installed runtime & dev dependencies: `groq-sdk`, `@vectorize-io/hindsight-client`, `@supabase/supabase-js`, `recharts`, `lucide-react`, `tsx`, `dotenv`, `@tailwindcss/postcss`, `@next/swc-wasm-nodejs`.
  - Initialized `shadcn/ui` and added base components (`button`, `card`, `badge`, `tabs`, `input`, `textarea`, `select`, `separator`).
  - Added `scripts/run-next.mjs` and `postcss.config.mjs` so local Windows builds use `@next/swc-wasm-nodejs` + `--webpack` (bypassing Windows Application Control blocks on native `.node` binaries) while Vercel Linux builds run standard native SWC.
  - Created `supabase/schema.sql` with the 8 Postgres tables (`creators`, `posts`, `post_metrics`, `post_tags`, `audience_snapshots`, `comments`, `experiments`, `chat_messages`) and indexes.
  - Created `.env.example` and updated `.gitignore` (ignoring `.env*` except `.env.example`, and ignoring `/nodejs/`).
  - Verified `npx tsc --noEmit` and `npm run build` pass cleanly.
- **Task 2 (Completed — `scripts/seed.ts` + Schema Alignment)**:
  - Aligned `supabase/schema.sql` columns with the seed & feature specs (`hashtags`, `duration_sec`, `posted_at`, `reach`/`comments` in `post_metrics`, structured `topic`/`hook_style`/`tone`/`cta_type` in `post_tags`, `sentiment` in `comments`, `gender_split` in `audience_snapshots`, `start_date`/`end_date`/`verdict` in `experiments`).
  - Created `scripts/seed.ts` (`npx tsx scripts/seed.ts`, plus `--dry-run` preview mode) generating 1 demo creator (`@hyderabad.rasoi`, Ananya Rao), 120 posts over 90 days (84 reels / 24 carousels / 12 static), 120 `post_metrics`, 120 `post_tags`, 500 `comments` (~30% questions with repeated topics in English/Hinglish/Telugu-English), 3 weekly `audience_snapshots`, and 3 `experiments` (`confirmed`, `rejected`, `inconclusive`), with all 6 planted patterns + ±16–18% noise.
  - Verified `npx tsc --noEmit` passes and ran `npx tsx scripts/seed.ts --dry-run` (live Supabase seeding awaits `.env.local` with Supabase keys + running `supabase/schema.sql` in Supabase SQL Editor).
- **Task 3 (Completed — Analytics Layer & Read API Routes)**:
  - Defined TypeScript interfaces for DB tables and API responses in `lib/types.ts`.
  - Created server-only Supabase admin client + query helpers in `lib/supabase.ts`.
  - Implemented pure analytics helpers in `lib/analytics.ts` (`engagementRate`, `getBaselines`, `buildHeatmap` in IST with `<2` posts nulled, `styleRollup`, `detectFatigue` over 14d vs prior 14d with 4-week trend, and `summarize`).
  - Added `GET /api/dashboard?days=7|30`, `GET /api/audience`, and `GET /api/posts`.
  - Verified `npx tsc --noEmit` and `npm run build` pass cleanly; applied `supabase/schema.sql` (plus RLS enabled and `service_role` table grants) to Supabase project `ldvjhhylvpmqabxkalvu`, ran `npx tsx scripts/seed.ts` live, and verified `GET /api/dashboard?days=7`, `GET /api/audience`, and `GET /api/posts` all return HTTP `200` with live Supabase data (top slot: Friday 7:00 PM IST at `2.12x`, `"Day in my life"` flagged at `40.6%` drop, `"question hook"` at `1.52x`).
- **Task 4 (Completed — LLM, Hindsight Memory, `scripts/seed-memory.ts`, & AI API Routes)**:
  - Implemented `lib/llm.ts` (`groq-sdk`, default `llama-3.3-70b-versatile` with `GROQ_MODEL` override and automatic `model_not_found` fallback to `openai/gpt-oss-120b` / `qwen/qwen3.8-27b` / `openai/gpt-oss-20b`, supporting both JSON completion and multi-round tool calling).
  - Implemented `lib/memory.ts` (`@vectorize-io/hindsight-client`, bank `"creator-demo"`, optional `HINDSIGHT_API_KEY`).
  - Created `scripts/seed-memory.ts` retaining 8 creator experiences/goals/experiment verdicts into `"creator-demo"` (`--dry-run` verified; live seeding awaits `HINDSIGHT_API_KEY` for `https://api.hindsight.ai` or a local Hindsight URL).
  - Added `POST /api/post-mortem`, `GET/POST /api/memory`, `GET/POST/PATCH /api/experiments`, and `GET/POST /api/chat` (5 Groq tools + Supabase persistence).
  - Verified `npx tsc --noEmit`, `npm run build`, and live calls to `/api/experiments`, `/api/memory`, `/api/post-mortem`, and `/api/chat`.
- **Next**: Proceed to Task 5 — Build the 4 UI screens (`/`, `/audience`, `/post-mortem`, `/memory`) + navigation using Tailwind + shadcn/ui + Recharts.
