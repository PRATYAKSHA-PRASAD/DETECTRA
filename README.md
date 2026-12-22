# Detectra

**Every bug leaves a trace, waiting to be detected.**  
The Sleepless Semicolon · [Night Shift 2026](https://www.wemakedevs.org/hackathons/nightshift) · [MIT](LICENSE)

Detectra turns documented Python functions into a reviewable test plan. Two Omega agents cooperate: **Scout** identifies the main risk in each contract, then **Architect** proposes boundary inputs. Detectra preserves documented results and flags missing expectations for review rather than asking an LLM to invent the right answer.

**Phase 1 stops at planning.** It does not run the target, diagnose a defect, apply a fix or claim an overnight run. The original [Night Depot](examples/night_depot) fixture has two functions and twelve documented expectations. For example, six parcels require one crate and seven require two. A newly proposed input without a documented answer gets `expected: null` and `oracle: "needs-review"`.

## Quick start

From the project root on Linux/WSL, use Node 22.18+ (tested on 22.24.0), npm and Python 3.8+ on `PATH`. No Python packages, credentials, Docker or global npm installs are needed for offline use.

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

Use only stationary repositories you are authorized to inspect. The offline parser accepts documented public top-level `def name(x: int) -> int` functions without decorators, optional parameters or generators. Use standalone docstring lines such as `6 -> 1` or `-1 -> ValueError` (integers up to 15 digits). Only UTF-8 Python files are supported; syntax must parse on the installed Python. Limits: 100 Python files, 1 MiB source, 1–32 targets, 24 KB serialized contracts. Hidden directories and symlinks are skipped. The parser is not an execution sandbox.

Optional `--local` uses the loopback Ollama endpoint from Omega cookbook 04. Set `OMEGA_MODEL` in your shell to an installed local-only model that returns strict JSON. This path needs a trusted local server and has not been live-tested here. `.env.example` documents variables; there is no automatic `.env` loading.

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

**AI tools disclosure:** Tirion is the primary implementation agent. ChatGPT assists with ideation, architecture, technical guidance and troubleshooting. Omega orchestrates the autonomous agents.

[SonarScanner CLI](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/scanners/sonarscanner-cli) reads `sonar-project.properties` and `lcov.info`. From an authorized checkout, provide `SONAR_TOKEN` through a secret store, run `npm run coverage`, then `sonar-scanner` **only when authorized to upload analysis**. The scanner waits for the existing quality gate. Configuration is not a passing gate. Do not alter the event gate or commit tokens.

See [architecture and safety boundaries](ARCHITECTURE.md) and the [submission checklist](docs/HACKATHON_CHECKLIST.md). Next: isolate execution in Docker, build reproducible test batches, then minimize failures and write regression tests and a morning report.
