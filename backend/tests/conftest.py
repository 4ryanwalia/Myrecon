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
    # The scanner revision is cached for the life of the process. A test that
    # replaces it must not see one that an earlier test computed for real.
    from core import scan_jobs
    getattr(scan_jobs.engine_fingerprint, "cache_clear", lambda: None)()


@pytest.fixture(autouse=True)
def no_early_github_lookup(monkeypatch, request):
    # A checkpoint with a GitHub match starts a real lookup in the background.
    if request.node.path.name != "test_profile_details.py":
        monkeypatch.setattr("services.scan_job_runner.start_code_check", lambda job: None)
