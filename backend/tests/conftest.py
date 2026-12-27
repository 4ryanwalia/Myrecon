import os
import sys

import pytest

_BACKEND = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# CLI integration tests also run from backend/ in CI.
sys.path.insert(0, os.path.dirname(_BACKEND))
sys.path.insert(0, _BACKEND)


@pytest.fixture(autouse=True)
def avoid_unrequested_registration_network(monkeypatch, request):
    # Provider/parser tests must not accidentally fan out email fixtures to
    # 100+ real services. The dedicated adapter tests inject their own runtime.
    if request.node.path.name != "test_registered_accounts.py":
        monkeypatch.setattr("modules.registered_accounts.scan_registered_accounts",
                            lambda email: {"status": "skipped", "services": [], "checked": 0, "attempted": 0})


@pytest.fixture(autouse=True)
def forget_live_workers(monkeypatch):
    # Live workers and their tasks are process memory; one test's worker must
    # not look alive to the next.
    monkeypatch.setattr("core.worker_tasks._workers", {})
    monkeypatch.setattr("core.worker_tasks._tasks", {})
    monkeypatch.setattr("modules.registered_accounts._remote_paused_until", 0.0)
