# Krikbuzz Live skill map

Load only skills needed for the current task, using one copy each. For the 15 identical workflow duplicates, the canonical files are `~/.agents/skills/<name>/SKILL.md`. Keep the existing untracked project copies outside the clean setup worktree. Use the project-specific skills from the original checkout. Resolve its path with `git worktree list` and open `.agents/skills/<name>/SKILL.md` there. Review those files before use. This setup installs no skills.

| Skill | Category and trigger | Safety and ownership |
|---|---|---|
| `using-superpowers` | Select skills relevant to the task | Use the canonical copy and apply the owner-requested scope first. |
| `brainstorming` | Resolve design choices before implementing a new subsystem | Record routine decisions under the standing authorization. Escalate changes to the locked architecture or graded contracts. |
| `writing-plans` | Create an executable plan for a bounded milestone | Include independent acceptance tests, dependencies, file ownership, and the gate. |
| `subagent-driven-development` | Delegate planned implementation and independent review | One root and at most two concurrent subagents. Use automated QA by default. Separate write scopes and worktrees. The root controls integration. |
| `dispatching-parallel-agents` | Run independent investigations or isolated changes concurrently | Keep dependent DB/schema work sequential and use separate test state. |
| `using-git-worktrees` | Isolate implementation or verification | Start from verified main, preserve dirty checkouts, and avoid destructive cleanup. |
| `test-driven-development` | Add behavior or repair a defect | Observe the intended failure. Use real PostgreSQL for lock and transaction assertions. |
| `requesting-code-review` | Review an exact commit before integration | Independently review the diff and affected dependencies. Record findings and reviewed SHA. |
| `receiving-code-review` | Evaluate findings before fixing | Verify against code and the locked spec. Re-review any changed head. |
| `systematic-debugging` | Diagnose baseline, CI, or functional failures | Gather evidence before fixes. Keep production and secrets out of repros. |
| `verification-before-completion` | Report results or merge | Record actual commands, test results, and required PR CI for the exact head. |
| `finishing-a-development-branch` | Integrate approved private-repo work | Standing authorization covers routine PRs under AGENTS.md. Explicit approval still applies to reserved actions and destructive cleanup. |

| Specialized skill | Trigger | Safety and source |
|---|---|---|
| `supabase-postgres-best-practices` | SQL schema, locking, migrations, and query plans | Original project copy. Use direct `pg`, parameterized SQL, and isolated fixtures. |
| `vercel-react-best-practices`, `vercel-composition-patterns` | React performance or composition | Original project copies. Apply React guidance within Vite. The deployment architecture remains Docker/EC2. |
| `web-design-guidelines` | UI accessibility and interaction review | Original project copy. Verify in a browser when available. |
| `docker-compose-patterns`, `docker-build-strategies`, `docker-project-foundations`, `docker-docs` | Local infra, build, or production design review | Original project copies. Use disposable test resources and the locked deployment target. |
| `docker-destructive-guardrails` | Any proposed destructive Docker action | Original project copy. Explicit owner approval and a description of affected data are required. |

Workflow skills that say to seek approval for routine design, pushes, or merges use the narrower project authorization in AGENTS.md. Credentials, publication, deployment, paid infrastructure, destructive operations, force-pushes, and higher-level permission gates still require their applicable approval. Skip unrelated deployment, hosting, credential-management, and agent sandbox provisioning skills. A missing local skill is a tooling gap. Use the checked-in plan and project policy rather than fetching an unreviewed replacement.
