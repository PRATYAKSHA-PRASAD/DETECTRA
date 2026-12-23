# Running the controlled benchmark

Use the Docker-enabled WSL terminal. Do not change socket permissions, run the project as root, or supply arbitrary submissions. A temporary group shell does not give another running terminal Docker access. Keep an authorized local Docker daemon running throughout. `runs/` is local evidence, not a repository of fixtures: keep it private and do not edit or recycle IDs during a run.

## Preflight and short verification

```bash
cd ~/Detectra
node -v
docker info --format '{{.ServerVersion}}'
docker image inspect python:3.12-slim --format '{{.Id}}'
npm run check
DETECTRA_DOCKER_TEST=1 node --test tests/docker.test.ts tests/hunt.test.ts
npm run shift -- --id adapter-check-01 --minutes 1 --seed 42
npm run verify:run -- --id adapter-check-01
cat runs/docker/adapter-check-01/morning.md
```

If the image is absent, provision `docker pull python:3.12-slim` manually first. Avoid changing the image or checkout between attempts. The Docker tests use temporary directories. `shift` keeps the evidence and checks its budget **after a complete round**, so one minute can take several minutes. The test and short shift are not overnight evidence. Use a new ID for another independent measurement.

Expected assertions, not claimed measurements: each of six functions should have decisive outcomes; all three labelled faults should be detected, zero controls flagged, and no unresolved infrastructure errors. The known examples are `cartons_faulty(12)` (2 vs 1), `postage_faulty(500)` (425 vs 350) and `checkout_faulty(5000)` (5000 vs 4500). Review actual outputs in `morning.json`. The labels deliberately describe the benchmark and are not evidence of general accuracy.

## Reproduce one generated Python test

Only for the original, reviewed fixture. Inspect the generated test first. From the repository root, set `id` to the verified run. This example reads the generated test over stdin and mounts **only** the original module read-only. The automated engine uses no bind mounts. Do not mount the repository or Docker socket.

```bash
id=adapter-check-01
file="runs/docker/$id/regressions/test_checkout_faulty_5000.py"
cat "$file"
set -o pipefail
timeout 15s docker run --rm --pull=never --network=none --read-only \
  --user=65534:65534 --cap-drop=ALL --security-opt=no-new-privileges:true \
  --memory=96m --memory-swap=96m --cpus=0.5 --pids-limit=16 --ulimit cpu=3:4 \
  --ulimit nofile=64:64 --ulimit core=0:0 --log-driver=none \
  --mount "type=bind,src=$PWD/examples/night_depot_bench/benchmark.py,dst=/work/benchmark.py,readonly" \
  --workdir /work -i python:3.12-slim python -B -S - < "$file" 2>&1 | head -c 16384
```

A reproduced faulty implementation should produce a `unittest` assertion failure with the recorded values. A setup error, missing file or timeout is **not** reproduction. The regression is reusable with a corrected authorized module named `benchmark.py` in the same isolated environment.

## Unattended workload — launch only after explicit approval

This is a bounded exhaustive-style sample, not a timer loop. The supervisor caps work at 1,000 rounds × 6 functions × 16 new randomized inputs, plus first-round boundary/contract probes and independent reduction/verification calls. Each primary input is scheduled once per function. The worker stops after completing a round at or above the requested recorded active duration. If work runs out early, it exits 2 rather than padding time. The duration includes actual orchestration, checkpointing and executions; it is not Docker CPU time. Configurable active budgets are 1–720 minutes. Individual rounds may overrun a requested minimum.

**Readiness gate:** verify the revised Docker suite, short supervisor run and report first. Check storage, power, WSL sleep behavior, Docker availability, sufficient event time and evidence policy. No six-hour soak has been established by the short tests. Default `shift` is reproducible and uses deterministic Omega tool policies, **not** sustained generative AI. If live reasoning is required, validate a trusted local-only Ollama model first (`OMEGA_MODEL`, `--local`); this enables Scout and Architect at planning time only. Do not represent later deterministic batches as LLM calls or the separate Phase 1 OAuth run as part of this workload. No automatic paid fallback.

After approval only, a fresh **365-minute** run leaves a five-minute duration margin. Leave substantially more time for the last round and submission. Do not reuse the short-run ID.

```bash
cd ~/Detectra
npm run shift -- --id night-01 --minutes 365 --seed 20261222
```

From another terminal, observe without intervening:

```bash
cd ~/Detectra
tail -F runs/docker/night-01/events.jsonl
```

`started` and `completed` identify tasks. The Challenger completion includes seed and input count. A long Investigator call can be busy without emitting another task event. The database is locked during execution; do not open it or launch competing workers. Use `Ctrl+C` on **tail only** to stop monitoring.

The ledger retries a failed task once. The supervisor can restart a crashed worker twice, with the same parameters; no sleep is inserted. It stops on a normal exit, budget exhaustion or an operator termination signal. It cannot survive WSL shutdown itself. Outside an evidence run, repeat the identical launch command after addressing a fault; already committed work is reused, not counted again. A manual restart is intervention. Record it honestly and restart the qualifying window if necessary.

After completion:

```bash
npm run verify:run -- --id night-01 --overnight
cat runs/docker/night-01/morning.md
```

The verifier checks log/report consistency, task uniqueness, handoff inputs, counts, regression artifacts, recorded active and wall times. `--overnight` requires six hours of both recorded active time and elapsed wall time. It accepts a worker restart only when the original supervisor supplied matching session and parent IDs, consecutive generation numbers and the previous worker's PID and abnormal exit. Reopening by hand, changing supervisors, or missing recovery provenance fails this check. This is local operational evidence, not tamper-proof attestation. It cannot prove lack of human interaction or certify competition eligibility. Preserve the original logs, report, image ID and local database. Review for secrets before sharing evidence. Do not publish the database.
