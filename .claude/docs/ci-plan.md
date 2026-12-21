# CI plan for civic-cycle

## Context
The repo has no CI. Only `import-meetings.yml` and `weekly-digest.yml` exist, and both are cron jobs. Pull requests, including Dependabot's, get no checks. That is why the 10 Dependabot PRs were hand-verified locally with tsc, lint, tests and build. The goal is automatic checks on every PR, and less Dependabot noise.

Already done: radix, lucide-react, zod and eslint-config-next bumps are on `main` (c887b19), and the 8 matching Dependabot PRs are closed. Still open: #80 (`motion` 14) and #85 (`framer-motion` 14).

## Step 0: put this plan on main
Commit this plan as `.claude/docs/ci-plan.md`. Specs and plans belong in `.claude/docs/`, not directly in `.claude/`. Do it from a worktree or branch that can push to `origin/main`. Local `main` is checked out in `../civic-cycle-vote-counts`, so push with `git push origin <branch>:main` after confirming a fast-forward.

## Step 1: `.github/workflows/ci.yml`
- Triggers: `pull_request` and `push` to `main`. Add a `concurrency` group keyed on the ref with `cancel-in-progress` so new pushes cancel old runs.
- `permissions: contents: read`.
- One job on `ubuntu-latest`:
  1. `actions/checkout`.
  2. `pnpm/action-setup`, which reads `packageManager` (pnpm 11.1.2).
  3. `actions/setup-node` with `cache: pnpm`. The Node version needs a decision, because there is no `.nvmrc` or `engines` field. Pin to the local version (check `node -v`) and add `.nvmrc`.
  4. `pnpm install --frozen-lockfile`.
  5. `npx tsc --noEmit`.
  6. `pnpm lint`.
  7. `pnpm test run`.
  8. `pnpm build`.
- Build env: set placeholder values for the vars the build reads. `NEXT_PUBLIC_SUPABASE_URL` is used in `next.config.ts` CSP. Also set `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_APP_URL`, `ADMIN_EMAILS` and `CRON_SECRET`. Use dummy values, not real secrets. The full var list is in `.env.example`. Verify empirically whether the build needs each one. Local `.env.local` is gitignored, so CI will not have it.
- Tests must not call live services. Live email tests are already gated behind `RUN_LIVE_EMAIL_TESTS`.
- Always start from a clean checkout. Local `.next/dev/types` went stale and broke tsc and build until it was deleted.

## Step 2: tune `.github/dependabot.yml`
Currently a bare weekly npm config with a limit of 10.
- Add `groups`: one for `@radix-ui/*` and `radix-ui`, and one for all minor and patch updates. This gives one PR instead of ten.
- Put `motion` and `framer-motion` in one group, since they are the same library.
- Ignore semver-major updates, or label them, so majors are handled on purpose. Today that means #80 and #85.
- Add a `github-actions` ecosystem entry so workflow actions stay current.
- Optional later: auto-merge green patch and minor PRs with `gh pr merge --auto`.

## Step 3: branch protection (manual, in repo settings)
Require the `ci` check on `main`. Without this the workflow only advises. This cannot be done from the repo, so the user does it in GitHub settings.

## Later, optional
Weekly `pnpm audit --prod`; CodeQL; a Supabase types drift check against `types/database.ts`; a guard that fails PRs that hand-edit `components/ui/`.

## Open decisions
- Node version to pin.
- Whether to auto-merge Dependabot PRs.
- Whether #80 and #85 (motion 14) get their own upgrade branch next.

## Verification
- Open a throwaway PR that touches only `ci.yml`. Confirm the job passes on a clean runner, and that it fails when a type error or failing test is introduced.
- Run `act` or push a branch to check the placeholder env values are enough for `pnpm build`.
- After the `dependabot.yml` change, check Dependabot's next run opens grouped PRs, and that CI runs on them.
