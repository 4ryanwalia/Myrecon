"""One email account check in its own process, for the Colab worker.

The address arrives on stdin and the verdicts leave on stdout, so it is never
in a command line, a file or a notebook output. A separate process also keeps
the checker's network libraries apart from the notebook's own copies and lets
the worker stop a check that hangs.
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

# tools/colab_worker.py stops this process at 24 seconds, start-up included.
LIMIT_SECONDS = 20
_EMAIL = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")


def main():
    from modules import registered_accounts
    if sys.argv[1:] == ["--ready"]:
        import holehe  # noqa: F401 - prove the optional runtime is really here
        import httpx  # noqa: F401
        import trio  # noqa: F401
        print(registered_accounts.fingerprint())
        return
    email = json.loads(sys.stdin.read(1024)).get("email", "")
    if not isinstance(email, str) or not _EMAIL.fullmatch(email):
        raise SystemExit(2)
    answer = registered_accounts._run_checks(email, diagnostics=False, limit_seconds=LIMIT_SECONDS)
    print(json.dumps(registered_accounts.for_wire(answer)))


if __name__ == "__main__":
    main()
