# DETECTRA

Every bug leaves a trace, waiting to be detected

The Sleepless Semicolon · [Night Shift 2026](https://www.wemakedevs.org/hackathons/nightshift) · [MIT](LICENSE)

**A 5,000-cent cart should cost 4,500. It cost 5,000.** Detectra checked 39,420 cases overnight. One exposed the missing discount. Another revealed a postage overcharge. The remaining 584 failures all pointed to the same packing defect.

## Judge it in 2 minutes

| Time | Evidence | What to look for |
| --- | --- | --- |
| 0:00–0:30 | [Morning brief](docs/night-01/README.md) | Three orders, expected and actual charges or quantities, and a regression test for each defect. |
| 0:30–1:00 | [timeline.csv](docs/night-01/timeline.csv) | Find `19:58:13.070` UTC. Investigator picks up Challenger’s batch 17 ms later. |
| 1:00–1:30 | [Interactive report](https://pratyaksha-prasad.github.io/DETECTRA/) · [Docker recovery log](docs/demo-01/events.jsonl) | Twelve tasks survived the interruption. All 37 completions were unique. |
| 1:30–2:00 | [SonarCloud dashboard](https://sonarcloud.io/dashboard?id=PRATYAKSHA-PRASAD_DETECTRA) · [Fix history](#how-the-work-was-checked) | Compare the live gate with the revision that cleared the nine findings. |

### Interactive morning report

[Watch the captioned walkthrough](https://pratyaksha-prasad.github.io/DETECTRA/#demo) · [Explore the report and replay the recovery log](https://pratyaksha-prasad.github.io/DETECTRA/). The short Docker restart is a separate run. [Check its hash and counts](docs/demo-01/README.md).


## What a team gets

A team can run a nightly check of documented boundaries, reproduce each distinct failure with a regression test and start the morning with a [brief](docs/night-01/README.md) that identifies what to fix first. The six-hour run detected all three seeded defects and flagged none of the three controls.

**Scope.** Only the pinned [Night Depot Python benchmark](examples/night_depot_bench/benchmark.py) executes during the hunt. Overnight agents use deterministic Omega policies. Other Python repositories receive static plans. Other languages are planned.

```mermaid
flowchart TB
  subgraph night["Overnight · deterministic Omega agents"]
    direction LR
    S[Scout] --> A[Architect] --> C[Challenger] --> I[Investigator]
    C -.-> DB[(SQLite checkpoints)]
    I -.-> DB
  end
  subgraph review["Separate follow-up · started by a developer"]
    direction LR
    P["Proposer (Tirion)"] --> V[Verifier] --> G["Gatekeeper (SonarQube)"]
  end
```

Scout identifies risks in the contracts. Architect proposes boundaries. Challenger generates reproducible inputs and Investigator compares isolated Docker results with independent references. [Operating instructions](docs/OPERATIONS.md) cover execution and recovery.

In the [follow-up](docs/REVIEW.md), Tirion chooses between two pre-written corrections per defect. A separate candidate passed [nine boundary checks](docs/night-01/validation.json). Gatekeeper checks the published revision. A person decides whether to release.

### Static planning with `npm run demo`

The [planning fixture](examples/night_depot) contains two functions and twelve documented expectations. Six parcels require one crate and seven require two. When a proposed input has no documented answer, Architect records `expected: null` and `oracle: "needs-review"`. This command stops after planning. The [Docker benchmark](#docker-benchmark) runs separately.

## Pull request review

[Follow a code change](docs/CHANGE_REVIEW.md) from an Omega worker to Tirion. A separate GitHub status records the decision for that exact commit. GitHub runs the test suite and SonarCloud checks the pull request. This workflow is separate from the overnight run and the later review of the repaired copy.

## How the work was checked

SonarQube Cloud marked all nine findings **closed as fixed**. The [analysis for 10b2ac8](https://sonarcloud.io/api/qualitygates/project_status?analysisId=364ce169-7d67-4bf4-8efb-08b3aa1b2d3f) passed on 23 December 2026 with **A for security on new code**. The [published revision](https://github.com/PRATYAKSHA-PRASAD/DETECTRA/commit/10b2ac8bb87a57addb2cd54b1634fc4735bc26a3) includes the recovery worker fix. Later revisions need their own analysis.

Git credits **Pratyaksha Prasad** as author of all three fix commits. Tirion was the primary implementation agent. The last finding surfaced in `paths.ts` and was addressed in both test workers by removing the command-line root.

| SonarQube finding | Reported file | Change | Fix commit | Result |
| --- | --- | --- | --- | --- |
| [S4036 PATH · pvsvq](https://sonarcloud.io/project/issues?id=PRATYAKSHA-PRASAD_DETECTRA&issues=AaKdV7I_I5wpabIpvsvq&open=AaKdV7I_I5wpabIpvsvq) | `src/oauth.ts` | Fixed PATH for Omega | [0ce450b](https://github.com/PRATYAKSHA-PRASAD/DETECTRA/commit/0ce450b0559152c43cef974fdda37e284ff6f52c) | Fixed |
| [S4036 PATH · pvsvo](https://sonarcloud.io/project/issues?id=PRATYAKSHA-PRASAD_DETECTRA&issues=AaKdV7I8I5wpabIpvsvo&open=AaKdV7I8I5wpabIpvsvo) | `src/repository.ts` | Fixed PATH for Python | [0ce450b](https://github.com/PRATYAKSHA-PRASAD/DETECTRA/commit/0ce450b0559152c43cef974fdda37e284ff6f52c) | Fixed |
| [S8707 path traversal · pvsvm](https://sonarcloud.io/project/issues?id=PRATYAKSHA-PRASAD_DETECTRA&issues=AaKdV7HxI5wpabIpvsvm&open=AaKdV7HxI5wpabIpvsvm) | `src/store.ts` | Checked the database path | [0ce450b](https://github.com/PRATYAKSHA-PRASAD/DETECTRA/commit/0ce450b0559152c43cef974fdda37e284ff6f52c) | Fixed |
| [S8707 path traversal · YdssY](https://sonarcloud.io/project/issues?id=PRATYAKSHA-PRASAD_DETECTRA&issues=AaKhT6usdRLvphnYdssY&open=AaKhT6usdRLvphnYdssY) | `src/paths.ts` | Hardened path checks | [f7f4880](https://github.com/PRATYAKSHA-PRASAD/DETECTRA/commit/f7f4880b671091352903f8ebd65db4e6e6a4e625) | Fixed |
| [S8707 path traversal · YdssZ](https://sonarcloud.io/project/issues?id=PRATYAKSHA-PRASAD_DETECTRA&issues=AaKhT6usdRLvphnYdssZ&open=AaKhT6usdRLvphnYdssZ) | `src/paths.ts` | Hardened path checks | [f7f4880](https://github.com/PRATYAKSHA-PRASAD/DETECTRA/commit/f7f4880b671091352903f8ebd65db4e6e6a4e625) | Fixed |
| [S8707 path traversal · pvsvp](https://sonarcloud.io/project/issues?id=PRATYAKSHA-PRASAD_DETECTRA&issues=AaKdV7I8I5wpabIpvsvp&open=AaKdV7I8I5wpabIpvsvp) | `src/repository.ts` | Restricted repository roots | [f7f4880](https://github.com/PRATYAKSHA-PRASAD/DETECTRA/commit/f7f4880b671091352903f8ebd65db4e6e6a4e625) | Fixed |
| [S8705 argument injection · Ydssa](https://sonarcloud.io/project/issues?id=PRATYAKSHA-PRASAD_DETECTRA&issues=AaKhT6vWdRLvphnYdssa&open=AaKhT6vWdRLvphnYdssa) | `src/shift.ts` | Validated supervised worker arguments | [f7f4880](https://github.com/PRATYAKSHA-PRASAD/DETECTRA/commit/f7f4880b671091352903f8ebd65db4e6e6a4e625) | Fixed |
| [S8706 connection string injection · pvsvn](https://sonarcloud.io/project/issues?id=PRATYAKSHA-PRASAD_DETECTRA&issues=AaKdV7HxI5wpabIpvsvn&open=AaKdV7HxI5wpabIpvsvn) | `src/store.ts` | Restricted SQLite connection paths | [f7f4880](https://github.com/PRATYAKSHA-PRASAD/DETECTRA/commit/f7f4880b671091352903f8ebd65db4e6e6a4e625) | Fixed |
| [S8707 path traversal · KQclS](https://sonarcloud.io/project/issues?id=PRATYAKSHA-PRASAD_DETECTRA&issues=AaKhrWVBKEsU7_AKQclS&open=AaKhrWVBKEsU7_AKQclS) | `src/paths.ts` | Removed CLI root from recovery workers | [29d09c5](https://github.com/PRATYAKSHA-PRASAD/DETECTRA/commit/29d09c50dca0a3c5a5eafc85b671cae337eb31dc) | Fixed |

## Quick start

From the project root on Linux/WSL, use Node 22.24.0, npm and a trusted system Python 3.8–3.12 (3.8.10 tested for discovery; 3.12 for Docker). No Python packages, credentials, Docker or global npm installs are needed for offline use.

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

Use only stationary repositories you are authorized to inspect. CLI `--repo` accepts directories within the current working directory or Detectra project, without `..` or symlinks. To analyze an external checkout, set `DETECTRA_REPO_ROOT` to its absolute canonical path in the operator's shell and pass that same path to `--repo`. Run IDs contain 1–64 ASCII letters, digits, `_` or `-`, start with a letter or digit, and cannot be reserved device names. Keep the run tree private and owned by the invoking account. Detectra resolves system Python and Docker in trusted OS bin directories, not a project-controlled PATH. Install Omega alongside the active Node binary or in a trusted system bin directory. The offline parser accepts documented public top-level `def name(x: int) -> int` functions without decorators, optional parameters or generators. Use standalone docstring lines such as `6 -> 1` or `-1 -> ValueError` (integers up to 15 digits). Only UTF-8 Python files are supported; syntax must parse on the installed Python. Limits: 100 Python files, 1 MiB source, 1–32 targets, 24 KB serialized contracts. Hidden directories and symlinks are skipped. The parser is not an execution sandbox.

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

The six functions form three intentionally labelled pairs: carton packing, postage and checkout discounts. The six integration tests check the Docker workflow, including detection of the three seeded defects and the three clean controls. The [overnight record](docs/night-01/README.md) documents duration separately. These results cannot estimate accuracy on other projects. Revalidate when adapters or recovery behavior change.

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

**Tool disclosure.** Tirion was the primary implementation agent. ChatGPT assisted with design and troubleshooting. Codex assisted with recovery, implementation, verification, documentation and the final video pass. Claude reviewed the design and edited an earlier demo. Codex prepared the dashboard and the new cut with synthetic narration. Omega orchestrates the agents.

[SonarScanner CLI](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/scanners/sonarscanner-cli) reads `sonar-project.properties` and `lcov.info`. From an authorized checkout, provide `SONAR_TOKEN` through a secret store, run `npm run coverage`, then `sonar-scanner` **only when authorized to upload analysis**. The scanner waits for the existing quality gate. Configuration is not a passing gate. Do not alter the event gate or commit tokens.

See [architecture and safety boundaries](ARCHITECTURE.md) and the [submission checklist](docs/HACKATHON_CHECKLIST.md). Future work includes broader contract support and additional language adapters.
