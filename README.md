# Civic Cycle

AI-powered meeting summaries for Fairfax County FCPS School Board meetings. Imports agendas from BoardDocs, generates structured summaries with Claude, and delivers keyword alerts and digest emails to subscribers.

Self-hosted via Docker + Caddy. Not on Vercel.

---

## Architecture

```
BoardDocs API
    │
    ▼
/api/boarddocs/meetings/[id]/import   ← admin-triggered import
    │  creates meeting row (pending)
    │  auto-triggers summarization
    ▼
/api/meetings/[id]/summarize           ← POST to start / retry
    │  pending → processing → summarized | failed
    │  calls Claude (claude-sonnet-4-6), stores summary
    ▼
Public browse / search / meeting detail pages

Cron jobs (triggered externally via CRON_SECRET):
  /api/cron/import-meetings   ← catch up all meeting types since each district's latest meeting
  /api/cron/send-alerts       ← match keywords, send Resend emails
```

---

## Stack

| Layer | Technology |
|---|---|
| Framework | Next.js 16 App Router, TypeScript strict |
| Styling | Tailwind v4, shadcn/ui |
| Database | Supabase (PostgreSQL + Auth + RLS) |
| AI | Anthropic API — `claude-sonnet-4-6` |
| Email | Resend |
| Package manager | pnpm |
| Task runner | Vite Plus (`vp`) |
| Hosting | Docker + Caddy (self-hosted) |

---

## Environment Variables

Copy `.env.example` to `.env.local` and fill in all values.

### Required

| Variable | Description |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon/public key |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service role key (bypasses RLS) |
| `BOARDDOCS_RESULTS_GRACE_DAYS` | Days to poll completed meetings for delayed official results (default `21`, range `1`-`90`) |
| `NEXT_PUBLIC_APP_URL` | Public URL of the app, e.g. `https://civiccycle.app` |
| `ANTHROPIC_API_KEY` | Anthropic API key for Claude |
| `RESEND_API_KEY` | Resend API key for email delivery |
| `RESEND_FROM_EMAIL` | Sender address, e.g. `alerts@civiccycle.app` |
| `CRON_SECRET` | Shared secret for cron endpoint auth (Bearer token) |
| `ADMIN_EMAILS` | Comma-separated list of admin email addresses |

### BoardDocs

| Variable | Description |
|---|---|
| `BOARDDOCS_STATE` | Two-letter state code, e.g. `va` |
| `BOARDDOCS_DISTRICT` | BoardDocs committee/district ID |

### Supabase Auth Redirect URLs

Google OAuth redirects must be allow-listed in Supabase Auth. In the Supabase
Dashboard, set the Site URL to the public app origin, for example
`https://civiccycle.net`, and add every callback origin used for development or
production:

- `https://civiccycle.net/auth/callback`
- `http://localhost:3000/auth/callback`
- Any Cloudflare tunnel or preview URL exactly as opened in the browser, ending
  in `/auth/callback`

---

## Local Setup

### Prerequisites

- Node.js 24+
- Vite+ CLI (`vp`)
- pnpm 11+
- Docker + Docker Compose
- Supabase CLI (installed as a pinned project dev dependency)

### Steps

```bash
# 1. Install dependencies
vp install
# or: pnpm install

# 2. Copy and fill env vars
cp .env.example .env.local

# 3. Start local Supabase
pnpm exec supabase start

# 4. Start dev server
vp run dev
# or: pnpm dev
```

`supabase start` applies the local migration chain automatically. To verify a
clean replay, run `pnpm exec supabase db reset --local --no-seed`. Before any
linked database deployment, inspect `pnpm exec supabase migration list
--linked` and review `pnpm exec supabase db push --linked --dry-run
--include-all`; do not substitute a non-dry-run push without reviewing the
listed migrations.

The app runs at `http://localhost:3000`. Use `vp run dev:clean` if you hit
local cache issues, and use `vp run dev:turbo` only when specifically testing
Turbopack.

For Google OAuth in local development, add `http://localhost:3000/**` to
Supabase Auth's allowed redirect URLs. Keep the production callback URL there
too, e.g. `https://your-domain.example/auth/callback`. In Google Cloud, the
authorized redirect URI should remain Supabase's callback URL:
`https://<project-ref>.supabase.co/auth/v1/callback`.

---

## Import → Summarize Lifecycle

1. Admin visits `/admin/boarddocs` and browses available BoardDocs meetings.
2. Clicking **Import + Summarize** calls `POST /api/boarddocs/meetings/[id]/import`.
3. Import route creates a `meetings` row with `status: 'pending'`, then immediately kicks off summarization.
4. Summarization sets `status: 'processing'`, calls Claude, stores the result in `summaries`, then sets `status: 'summarized'` (or `'failed'` on error).
5. The meeting detail page is status-aware and shows appropriate messaging at each state.

**Status flow (never break this):**

```
pending → processing → summarized
                    ↘ failed
```

Any route that sets `processing` **must** set `summarized` or `failed` in all code paths including error handlers.

---

## Cron Endpoints

All cron endpoints require:

```
Authorization: Bearer <CRON_SECRET>
```

| Endpoint | Schedule (suggested) | What it does |
|---|---|---|
| `POST /api/cron/import-meetings` | Daily | Imports all meeting types from each district's latest stored meeting date onward; polls recent meetings for official results |
| `POST /api/cron/send-alerts` | Daily | Matches new summarized meetings against keyword alert preferences, sends emails |

---

Catch-up includes meetings on the latest stored date so additional meetings on
the same day are not missed. Future agendas do not advance that date. Districts
without stored meetings start with the last 60 days. Catch-up runs oldest first
and stops a district at its first import failure so later meetings cannot hide
the gap; other districts continue. Future meetings and meetings without official
results are saved pending, and existing complete agendas are preserved when a
refresh is incomplete.

## Data Model

| Table | Purpose |
|---|---|
| `meetings` | Imported meeting rows. Has `status`, `title`, `date`, `body`, `transcript_text`. |
| `summaries` | AI-generated summary for a meeting. `summary_text`, `topics`, `key_decisions`, `action_items`. |
| `alert_preferences` | Per-user keyword subscriptions. |
| `alert_history` | Record of every alert email sent or attempted. |
| `digest_subscribers` | Email addresses subscribed to periodic digest emails. |
| `user_roles` | Maps Supabase user IDs to roles (`admin`, `user`). |

---

## Commands

```bash
vp install        # Install dependencies with pnpm
vp run dev        # Start Next dev server
vp run dev:turbo  # Start dev server with Turbopack
vp run dev:clean        # Clear Next/Turbopack cache, then start dev server
vp run build            # Production build
vp run start            # Start production server
vp run lint             # ESLint
vp check                # Vite+ static checks
vp test                 # Test suite
vp test watch           # Test watcher
vp test run --coverage  # Coverage
```
