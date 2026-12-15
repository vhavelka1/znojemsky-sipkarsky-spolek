# Stage 2 — not ready for deployment

Starting point: deployed Stage 1 commit `8739a421ae5ff72d24e33e9167b5a270c2c1d4a0`.
The original working tree remains untouched and still contains earlier drafts.
No production changes are made from this worktree.

The scheduler and revision tracker are copied from earlier local work and their
four isolated tests pass. They are **not integrated**. Realtime score updates
are integrated into the form; a local browser test verified delivery without
sheet GETs and protection of a focused draft. The production-style five-second
full-sheet polling remains enabled because other mutations and recovery are not
yet covered. No migration or complete transport is ready to deploy.

## Local baseline

`scripts/local-sheet-baseline.mjs` creates 100 synthetic local accounts and
issues one concurrent full-sheet GET per account against local Next.js and
Supabase. It refuses non-loopback hosts and unknown Docker container names.
The development server, its synthetic data and background services make these
measurements unsuitable as production estimates. Database counters cover all
activity on the local Postgres database, not only the benchmark; rollbacks and
writes from unrelated activity appeared in one run. Block reads were zero from
warm cache and are not an estimate of production disk IO.

| Concurrent accounts | Requests in burst | p50 ms | p95 ms | DB commits observed | Returned tuples observed |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 10 | 869 | 880 | 215 | 17,868 |
| 25 | 25 | 1,803 | 1,848 | 610 | 39,253 |
| 50 | 50 | 3,907 | 4,035 | 1,409 | 80,900 |
| 100 | 100 | 7,574 | 7,770 | 2,199 | 133,684 |

Five-second polling mathematically makes approximately 12 full-sheet requests
per visible user per minute; this is not a measured optimized result. No
before/after comparison, complete browser regression, or load test of the
optimized solution has been performed.

## Work remaining

- Design and implement notifications/revisions scoped so an opponent and a
  revoked user cannot infer hidden lineup activity. Existing private Realtime
  channel authorization is cached; client-side unsubscribe alone is unsafe.
- Produce transactional updates for every match-sheet mutation, address
  concurrent lineup edits and block reveals, and ensure bounded replay or
  targeted reconciliation following event loss and connection recovery.
- Integrate the scheduler and tracker with the actual page; preserve focused
  and unsaved fields, retries, score calculations and all Stage 1 controls.
- Remove full-sheet polling only after the integrated replacement is proven.
- Run security, concurrency and browser regression tests and repeat the local
  10/25/50/100-user measurement for the completed implementation.
