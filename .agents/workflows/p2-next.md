# Next Task

Find the next task to work on from the DAG. Usage: `/p2-next` (the agent also routes here automatically at session start).

1. Run `git branch --show-current` and `git status --short`. If on `main`, propose a branch name `feat/<ID>-<slug>` (or `docs/<ID>-<slug>` for AR tasks).
2. Read `docs/dag-status.md`. Check `git log --oneline -20` against it. If a task is marked REVIEW but its branch is already merged, set it to MERGED.
3. READY = status TODO and every dependency MERGED. Rank:
   1. critical path (★), 2. near-critical (◆), 3. lowest level, 4. tasks owned by me (ask who I am once if unknown).
4. Show the top 3 READY tasks: ID, title, owner, effort, why it is ranked there. Recommend one.
5. If a task has slipped more than a day, or a critical task is blocked, say so, recompute the critical path, and propose: pair up, re-order, or use the cut line in the plan.
6. When I pick a task: set it to DOING with the branch name in `docs/dag-status.md`, then route:
   - AR tasks → `/p2-adr`, then `/new-diagram`
   - code tasks → `/p2-start-module`, then `/p2-tdd-feature`
   - D6/D1 (pipeline) → plan first, then implement
7. Use Graphify (`graphify query`) for the task's neighbours if `graphify-out/` exists.