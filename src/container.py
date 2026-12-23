"""Container-only single-call entry point. No host files or imports from the target."""

import json
import os
import signal
import sys


class Deadline(BaseException):
    pass


def timeout(*_):
    raise Deadline()


def evaluate(job):
    scope = {"__name__": "benchmark"}
    exec(compile(job["source"], "benchmark.py", "exec"), scope)
    function = scope[job["name"]]
    signal.signal(signal.SIGALRM, timeout)
    signal.setitimer(signal.ITIMER_REAL, 1)
    try:
        value = function(job["input"])
        if type(value) is not int or abs(value) >= 2**53:
            return {"kind": "unsupported"}
        return {"kind": "value", "value": value}
    except Deadline:
        return {"kind": "timeout"}
    except Exception as exc:
        return {"kind": "exception", "name": type(exc).__name__}
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)


if __name__ == "__main__":
    # Keep application prints off the result channel. Bound the lifetime even
    # when a supervising Node process dies or module initialization hangs.
    signal.alarm(4)
    reply = os.dup(1)
    with open(os.devnull, "w") as sink:
        os.dup2(sink.fileno(), 1)
        os.dup2(sink.fileno(), 2)
    outcome = evaluate(json.load(sys.stdin))
    os.write(reply, json.dumps(outcome).encode("ascii"))
