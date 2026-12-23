# Detectra

**Every bug leaves a trace, waiting to be detected.**

The Sleepless Semicolon Â· [Night Shift 2026](https://www.wemakedevs.org/hackathons/nightshift) Â· [MIT](LICENSE)

## A 5,000-cent cart should cost 4,500. It cost 5,000.

Detectra checks whether code still does what its contract promises. The overnight run found that missed discount, an extra postage charge and a spare carton. Start with the [morning brief](docs/night-01/README.md) for three reproducible cases and the decisions they require.

**6 h 05 min active · 39,420 cases · 3 of 3 seeded defects detected · 0 of 3 controls flagged.** Execution is limited to the pinned Night Depot Python benchmark. General repositories get static planning only.

| Stage | Owner | Handoff |
| --- | --- | --- |
| Read | Scout | Contract and risk for each documented function |
| Plan | Architect | Boundary ideas with missing expectations marked for review |
| Exercise | Challenger | Seeded inputs for a named function and round |
| Check | Investigator | Isolated results, reduced examples and regression tests |

[Run timeline](docs/night-01/timeline.csv) · [Recovery log](docs/night-01/recovery.txt) · [Quality gate](https://sonarcloud.io/dashboard?id=PRATYAKSHA-PRASAD_DETECTRA)

Detectra turns documented Python functions into a reviewable test plan. Two Omega agents cooperate: **Scout** identifies the main risk in each contract, then **Architect** proposes boundary inputs. Detectra preserves documented results and flags missing expectations for review rather than asking an LLM to invent the right answer.

**Phase 1 stops at planning.** It does not run the target, diagnose a defect, apply a fix or claim an overnight run. The original [Night Depot](examples/night_depot) fixture has two functions and twelve documented expectations. For example, six parcels require one crate and seven require two. A newly proposed input without a documented answer gets `expected: null` and `oracle: "needs-review"`.

**Phase 2 executes a separate, controlled [benchmark suite](examples/night_depot_bench/benchmark.py) in Docker.** Challenger builds reproducible batches. Investigator compares observed values with independent references, shrinks failures and writes regression tests and a morning report. The general `demo` command remains static-only. See [operating instructions](docs/OPERATIONS.md) for recovery, regression reproduction and unattended execution.

## After the overnight run

[Follow the repair review](docs/REVIEW.md) from an Omega request to Tirion through nine Docker checks and a revision-specific SonarQube decision. The proposed functions live in a separate file. The original failures remain reproducible.

## Quick start

From the project root on Linux/WSL, use Node 22.18+ (tested on 22.24.0), npm and a trusted system Python 3.8â€“3.12 (3.8.10 tested for discovery; 3.12 for Docker). No Python packages, credentials, Docker or global npm installs are needed for offline use.

```bash
npm ci --ignore-scripts
npm run check
npm run demo
cat runs/offline/night-depot/plan.json
cat runs/offline/night-depot/events.jsonl
```

The default uses the real Omega graph with an **offline deterministic provider**, not AI inference. The experimental SQLite warning on Node 22 is expected. Rerunning the same command reuses the saved plan. Change `--id` to start fresh; changing the Python snapshot under the same ID is refused.

### Live OpenAI subscription through Omega

Use the official Omega CLI (tested: 1.9.0). Tirion's authentication is separate. The following status command does not require a model call. If OpenAI OAuth is not configured, run `omega login openai --oauth` interactively, review the terms, then check again. Do not paste tokens or post the credential store.

```bash
omega --version
omega auth status
# Only when ready to use your ChatGPT plan allowance:
npm run demo -- --live --id night-live
cat runs/live/night-live/plan.json
```

This sends only the pinned Night Depot contracts, examples and agent instructions/analysis through the Omega CLI. It uses the `openai` backend with OAuth, not an API-key fallback. Each new agent step requests one model turn. A completed ID makes no new call. Auth problems, malformed answers or provider errors stop the workflow; correct the issue and rerun with the **same ID**. An unfinished call can consume quota again. Live, local and offline evidence never share run directories.

### Other repositories

```bash
npm run demo -- --repo examples/night_depot --id sample-review
node src/cli.ts --help
```

Use only stationary repositories you are authorized to inspect. CLI `--repo` accepts directories within the current working directory or Detectra project, without `..` or symlinks. To analyze an external checkout, set `DETECTRA_REPO_ROOT` to its absolute canonical path in the operator's shell and pass that same path to `--repo`. Run IDs contain 1â€“64 ASCII letters, digits, `_` or `-`, start with a letter or digit, and cannot be reserved device names. Keep the run tree private and owned by the invoking account. Detectra resolves system Python and Docker in trusted OS bin directories, not a project-controlled PATH. Install Omega alongside the active Node binary or in a trusted system bin directory. The offline parser accepts documented public top-level `def name(x: int) -> int` functions without decorators, optional parameters or generators. Use standalone docstring lines such as `6 -> 1` or `-1 -> ValueError` (integers up to 15 digits). Only UTF-8 Python files are supported; syntax must parse on the installed Python. Limits: 100 Python files, 1 MiB source, 1â€“32 targets, 24 KB serialized contracts. Hidden directories and symlinks are skipped. The parser is not an execution sandbox.

Optional `--local` uses the loopback Ollama endpoint from Omega cookbook 04. Set `OMEGA_MODEL` in your shell to an installed local-only model that returns strict JSON. This path needs a trusted local server and has not been live-tested here. `.env.example` documents variables; there is no automatic `.env` loading.

## Docker benchmark

Use a terminal with authorized non-root access to Docker. Provision the official Python image once; Detectra never pulls an image itself. Do not run Detectra with sudo or grant containers access to the Docker socket.

```bash
docker image inspect python:3.12-slim >/dev/null 2>&1 || docker pull python:3.12-slim
DETECTRA_DOCKER_TEST=1 node --test tests/docker.test.ts tests/hunt.test.ts
npm run hunt -- --id bench-01 --seed 42 --rounds 2 --size 4
npm run verify:run -- --id bench-01
cat runs/docker/bench-01/morning.md
```

`--size` controls additional random inputs **per function per round**, not the total. The first round also includes boundaries, examples and planner probes. `--seed` is an unsigned 32-bit integer. Reuse identical options and ID to recover; choose a new ID for a fresh execution. Changes to the pinned benchmark, image ID or options cannot silently reuse results.

To reproduce a generated test, follow the [isolated regression command](docs/OPERATIONS.md#reproduce-one-generated-python-test). Never run a target on the host.

The six functions form three intentionally labelled pairs: carton packing, postage and checkout discounts. The original manual Docker integration passed on Docker 26.1.3: 6 tests in 119.63 s, including assertions that all three deliberately faulty functions were flagged and no controls were flagged. This is a small, designed benchmark, **not** a general accuracy estimate or proof of six hours of execution. Revalidate when adapters or recovery behavior change.

`hunt` and `shift` use the official Omega SDK with deterministic policies by default. They run real Docker workloads, not live AI inference. `--local` requests local inference for Scout and Architect only, subject to the model prerequisites above. Challenger and Investigator use bounded tool calls, not an LLM oracle. The OAuth demonstration is separate. Python is implemented for unary integer functions; [other languages are planned](ARCHITECTURE.md).

## Recovery and verification

```bash
node --test tests/workflow.test.ts
npm run coverage             # offline tests and lcov.info
npm run format               # apply Biome formatting and safe fixes
npm run check                # strict types, lint, tests
```

The recovery test kills a real child process with `SIGKILL` while its offline planning call is blocked. It checks the second worker cannot take the database lock, then resumes in another process, counts actual calls and checks that committed tasks were not repeated. Test outputs live in temporary directories. To observe manual recovery, interrupt a running job after a checkpoint and repeat its command. Inspect `task.completed`, `resumed` and `reused` events; do not pass a new ID. A short job may finish before you interrupt it.

`runs/<mode>/<id>/` contains `state.sqlite`, `events.jsonl` and `plan.json`. Keep the database private: it includes contract text and checkpoint data. Preserve genuine logs separately and review before sharing. These files are ignored by Git.

## SonarQube Cloud and development

**AI tools disclosure:** Tirion is the primary implementation agent. ChatGPT assists with ideation, architecture, technical guidance and troubleshooting. Omega orchestrates the agents. Claude reviewed the design. Codex helped with recovery, validation, evidence preparation, documentation and the public SonarCloud lookup.

[SonarScanner CLI](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/scanners/sonarscanner-cli) reads `sonar-project.properties` and `lcov.info`. From an authorized checkout, provide `SONAR_TOKEN` through a secret store, run `npm run coverage`, then `sonar-scanner` **only when authorized to upload analysis**. The scanner waits for the existing quality gate. Configuration is not a passing gate. Do not alter the event gate or commit tokens.

See [architecture and safety boundaries](ARCHITECTURE.md) and the [submission checklist](docs/HACKATHON_CHECKLIST.md). Future work includes broader contract support and additional language adapters.
