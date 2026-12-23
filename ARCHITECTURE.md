# Detectra architecture

Detectra is a local TypeScript CLI, not a server. Node 22 strips erasable types; `tsc` checks them separately. No target package manager or repository-supplied command is invoked.

## From snapshot to test plan

1. `src/repository.ts` walks a stationary repository in sorted order, ignoring links, hidden entries and common build/vendor directories. It bounds depth, entries, Python files and bytes. SHA-256 binds the run to the same relative paths and UTF-8 contents sent to the parser. A retry reads and hashes files again to reject drift; it does not repeat committed discovery.
2. `src/agents.ts` defines an Omega `AgentWorkflowRunner` graph: `input → discover → scout → architect → plan`. The discovery tool runs only Detectra's `src/discover.py` under `python3 -I -S`, with the snapshot on stdin and a timeout. It uses `ast.parse`, not `import`, `eval` or target execution. This is static analysis, not a sandbox for hostile parser inputs.
3. **Scout** (Repository Analysis Agent) classifies the primary test risk per target. **Architect** (Test Planning Agent) gets the validated Scout output, including the original contracts, not a fresh scan. It proposes integer probes. The SDK defines the agents; the core runtime dispatches them. Neither graph agent is granted repository tools.
4. `src/planning.ts` validates cardinality, risk labels and integers, unions probes with documented examples and deduplicates per function. Only the original examples supply oracles. `null` means review required, never a passing test. Neither generated code nor model text can be executed as a test.

### Provider boundary

- **offline**: Omega's `functionModel` runs input-dependent deterministic policies. Useful for tests and a keyless demo; not AI evidence.
- **live**: `src/oauth.ts` restricts outbound input to the pinned Night Depot Python snapshot. Omega CLI 1.9.0 manages the subscription token and its refresh. The adapter checks `auth status --json` for configured `openai` OAuth, calls `omega chat --backend openai` once per agent using JSONL stdin and an empty temporary working directory, then discards transcripts. It does not forward API-key variables. The CLI is a separate process with its own built-in capabilities; preaction deny, one turn and rejecting any tool use are defense in depth, **not** general isolation. Do not remove the fixture restriction for untrusted repositories. The backend chooses its subscription model.
- **local**: opt-in Omega `chatCompletionsModel` with the loopback OpenAI-compatible Ollama endpoint. Only use a local-only model and trusted server. No automated remote fallback.

## Crash boundary

A directory under `runs/<mode>/<id>` owns one SQLite database. SQLite exclusive locking serializes writers, including during model calls, and the OS releases the lock on termination. `identity` pins version, mode, model, digest and run ID. Logical task IDs are `<mode>:<id>:<node>`; Omega invocation IDs may change on resume.

Omega awaits `workflow.checkpointed`. After each successful superstep, `src/store.ts` commits `SqliteVectorMemoryStore.putExact` on the fixed `latest` record and a completion event **in one transaction** using the same `node:sqlite` connection. No embedding service is needed. Failed checkpoints never replace this boundary. `runner.resume` restores Omega's outputs and next nodes; a committed final node regenerates `plan.json` without invoking the graph. JSONL and the plan use temporary files and rename. A crash before projection is repaired on restart. SQLite, not the exported log, is authoritative.

This is idempotent **committed** work, not exactly-once model billing. An interrupted call may run again before its checkpoint commits. Discovery is read-only, so the tool journal is explicitly off. Future mutating steps need their own idempotency keys. JSONL is rebuilt from the small event history; use an incremental export for a long-running queue. Do not use this short demo as a six-hour workload.

## Phase 2: language boundary

`src/language.ts` defines `LanguageAdapter`: identify files, snapshot source, extract signatures and contracts, optionally compile in isolation, prepare a bounded executor, encode inputs, parse outputs, classify exceptions and emit regression artifacts. `src/python.ts` binds the existing parser, `src/docker.ts` driver and regression writer. The adapter receives a snapshot; only the allowlisted benchmark is executable. `demo` and `hunt` share the Scout → Architect graph. Keep the original fixture separate: adding Python files to it changes its OAuth authorization digest.

| Priority | Languages | State |
| --- | --- | --- |
| 1 | Python | Implemented: public, documented, unary integer functions. Docker execution is restricted to Night Depot benchmarks. |
| 2 | C++, JavaScript | Planned; no compiler or runtime shipped |
| 3 | C, Java, TypeScript | Planned |
| 4 | Go, Rust, Kotlin, C# | Planned |

The extension API is experimental. A new adapter must supply its runtime and tests, an authorized source manifest and independent trusted contracts. Compiled languages must build inside a constrained container, never in a repository-provided host build. The current normalized domain is safe integers and documented `ValueError`; broader value/exception types are future work. No other language is advertised as working.

## Execution and evidence

- **Authorization:** Python entry name and SHA-256 of the sorted benchmark snapshot must match `nightDepot`. A distinct Docker image ID is resolved locally and bound to the run. No host import, image pull, Docker socket or file mounts. `src/container.py` is passed as the entry point; source and one input travel over stdin. Every call gets a fresh container, network off, UID/GID 65534, read-only root, no new privileges, no capabilities, 0.5 CPU, 96 MiB RAM with equal memory+swap, 16 PIDs, bounded file descriptors, CPU time and output. A one-second Python alarm classifies function timeouts. The ten-second Docker CLI limit and 16 KiB output cap protect the supervisor; transport failure, bad protocol and non-zero exits are infrastructure problems, not target mismatches. This is not a hostile multi-tenant sandbox.
- **Challenger:** `src/batches.ts` runs the Omega `generate_batch` tool. Round zero merges bounds, contract edges, examples and planner probes. A seeded stride coprime to the domain size traverses a permutation; a per-function set excludes duplicate scheduled inputs across rounds. Seeds and final inputs are persisted. Shrinking and fresh verification intentionally revisit inputs and are counted separately.
- **Investigator:** Omega runs `compare_batch` then selects `shrink_failures` only for discrepancies. `src/contracts.ts` uses independent TypeScript references and checks for conflicts with documented examples. Invalid probes do not execute. Missing/conflicting truth and unsupported results are inconclusive. Timeouts are counted separately. A matching expected exception is correct. A different exception or value mismatch is a candidate until replay succeeds. AI suggestions never supply truth.
- **Reduction:** `src/reduce.ts` probes closer valid edges and removes chunks of set bits from the distance to zero (or the nearest valid bound). It preserves mismatch class or exception name and records attempted inputs and outputs. A final independent call must reproduce the reduced result exactly. This bounded heuristic does not prove a globally minimal input. Reports retain original failures and deduplicate generated tests by function and reduced input.
- **Durability:** `src/schedule.ts` checkpoints the nested planner and schedules separate Challenger and Investigator tasks for each function and round. `src/ledger.ts` uses the same exclusive SQLite machinery as Phase 1. A primary key protects each committed task; its result and completion event share a transaction. Committed calls are replayed by task and ordinal, checking name and input. Verification has a distinct ordinal. Re-execution remains possible only for work not committed before interruption. Never reuse an ID after changing test logic. The journal rebuilds JSONL on reopen and appends during execution.
- **Reports:** `src/report.ts` projects Markdown, JSON and Python tests from committed tasks. Partial reports identify incomplete work after handled errors. A hard kill can leave exports behind the database; resume to repair them. JSON includes planner events, agent/tool histories, seeds, raw normalized outcomes, reduction steps, recoveries, limits and timing. It is the data source for a future UI; no dashboard is required.

A thrown execution error seals both the Omega tool policy and the current ledger cursor. The scheduler alone owns retries: a fresh attempt replays a contiguous committed prefix and continues at the failed ordinal. A gap or a different input fails closed, not as a new test observation. Never repair old evidence by silently deleting or renumbering calls.

## Unattended processing

`src/shift.ts` supervises one foreground worker at a time with at most two automatic restarts. `src/hunt.ts` also runs directly for a fixed work budget. Elapsed time is measured with the monotonic clock between durable events, not derived from the difference between wall timestamps. The scheduler checks its active-time threshold only after processing all functions in a round, and records the actual number of completed rounds for replay. A finite work cap prevents unbounded execution. Neither a downtime gap nor an artificial sleep is used to reach the threshold. After unexpected termination, a final uncommitted interval can be lost. `src/verify.ts` checks exported evidence, not competition eligibility. See [operations](docs/OPERATIONS.md).

## Design references

[Official Omega cookbook](https://github.com/future-agi/omega/blob/main/examples/cookbook/README.md), inspected at `357c5bf2`: 39 (checkpoint events, SIGKILL and resume), 41 (deduplicate due epochs; advance the schedule only after success), 52 (`52-supervise-cli-subagents`, supervised command workers and orphan recovery). Only the first is implemented here. The published `@future-agi` packages, not monorepo aliases, supply the runtime. Future work: apply 41 to real batches and evaluate 52 for a supervised Tirion reviewer with explicit authorization.
