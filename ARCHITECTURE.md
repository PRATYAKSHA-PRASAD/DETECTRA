# Phase 1 architecture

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

## Design references

[Official Omega cookbook](https://github.com/future-agi/omega/blob/main/examples/cookbook/README.md), inspected at `357c5bf2`: 39 (checkpoint events, SIGKILL and resume), 41 (deduplicate due epochs; advance the schedule only after success), 52 (`52-supervise-cli-subagents`, supervised command workers and orphan recovery). Only the first is implemented here. The published `@future-agi` packages, not monorepo aliases, supply the runtime. Future work: apply 41 to real batches and evaluate 52 for a supervised Tirion reviewer with explicit authorization.
