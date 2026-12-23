# Twelve tasks survived a live Docker interruption

The demo shows the operator killing the hunt process and restarting it with the same run ID and options. This short exercise on 23 December 2026 ran separately from [the six-hour benchmark](../night-01/README.md).

The [original event log](events.jsonl) records 12 completed tasks before [line 27](events.jsonl#L27). At 10:28:45.114 UTC, Detectra reported a `manual-or-unknown` recovery. The video shows the cause. The log shows what survived.

The unfinished `investigator:0:checkout_faulty` task started again. By the end, all 37 completed task names were unique across planning, 18 Challenger batches and 18 Investigator results. The log records 181 calls. Counting completions allows interrupted work to restart.

## Verify the copy and counts

From this directory, run the following with Node and `sha256sum`. The three numbers should be **12, 37, 0** for completions before recovery, total completions and duplicate completions.

```bash
sha256sum -c SHA256SUMS
node --input-type=module <<'JS'
import { readFileSync } from 'node:fs'
const rows = readFileSync('events.jsonl', 'utf8').trim().split('\n').map(line => JSON.parse(line))
const restart = rows.findIndex(row => row.event === 'recovered')
if (restart < 0) throw Error('Missing recovery')
const completed = rows => rows.filter(row => row.event === 'completed').map(row => row.task)
const tasks = completed(rows)
console.log(completed(rows.slice(0, restart)).length, tasks.length, tasks.length - new Set(tasks).size)
JS
```

[SHA-256 manifest](SHA256SUMS) · The published bytes match the local log. Field, task and summary checks plus a credential pattern scan found no secrets.
