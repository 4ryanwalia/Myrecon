import logging
from pathlib import Path
import subprocess
import sys
from unittest.mock import Mock

import httpx
import pytest
import trio

from core import worker_memory as memory
from modules import email_native_checks as native


@pytest.fixture(autouse=True)
def isolated_memory(monkeypatch):
    monkeypatch.setattr(memory, "_trim", None)
    monkeypatch.setattr(memory, "_last_collection", 0.0)
    monkeypatch.setattr(memory, "_active", 0)


def test_configure_glibc_before_threads(monkeypatch):
    libc = Mock()
    monkeypatch.setattr(memory.sys, "platform", "linux")
    monkeypatch.setattr(memory.ctypes, "CDLL", lambda name: libc)
    monkeypatch.delenv("MALLOC_ARENA_MAX", raising=False)
    memory.configure_allocator()
    libc.mallopt.assert_called_once_with(-8, 2)
    assert memory._trim is libc.malloc_trim
    monkeypatch.setenv("MALLOC_ARENA_MAX", "3")
    memory.configure_allocator()
    assert libc.mallopt.call_count == 1


@pytest.mark.skipif(sys.platform != "linux", reason="Linux Gunicorn deployment")
def test_allocator_in_isolated_linux_process():
    # Do not change the allocator policy of the pytest process itself.
    subprocess.run([sys.executable, "-c", """
import ctypes
from core import worker_memory as m
m.configure_allocator()
if hasattr(ctypes.CDLL(None), 'gnu_get_libc_version'):
    assert m._trim is not None
    assert m._rss_mb() > 0
    assert m._trim(0) in (0, 1)
"""], cwd=Path(__file__).resolve().parents[1], check=True, timeout=15)


def test_trim_is_rate_limited_and_skips_small_workers(monkeypatch):
    actions = []
    monkeypatch.setattr(memory.gc, "collect", lambda: actions.append("gc"))
    monkeypatch.setattr(memory, "_trim", lambda pad: actions.append(pad))
    sizes = iter([85, 195, 110])
    monkeypatch.setattr(memory, "_rss_mb", lambda: next(sizes))
    monkeypatch.setattr(memory, "_usage", lambda: (290, 512))
    memory.reclaim()
    assert not actions
    memory.reclaim()
    memory.reclaim()
    assert actions == ["gc", 0]


def test_budget_reserves_for_simultaneous_startups_and_releases_on_error(monkeypatch):
    # File cache is reclaimable. 350 MiB working size leaves space for one
    # more helper, even if its startup hasn't yet appeared in cgroup stats.
    stats = {"mem_mb": 460, "file_mb": 110, "mem_max_mb": 512}
    monkeypatch.setattr(memory.runtime_diag, "cgroup", lambda: stats)
    with pytest.raises(RuntimeError):
        with memory.optional_work() as first:
            assert first
            with memory.optional_work() as second:
                assert not second
            raise RuntimeError("interrupted")
    with memory.optional_work() as third:
        assert third
    assert memory._active == 0


def test_high_memory_reclaims_then_checks_again(monkeypatch):
    stats = {"mem_mb": 481, "file_mb": 4, "mem_max_mb": 512}
    monkeypatch.setattr(memory.runtime_diag, "cgroup", lambda: stats)
    with memory.optional_work() as allowed:
        assert not allowed
    monkeypatch.setattr(memory, "reclaim", lambda: stats.update(mem_mb=310))
    with memory.optional_work() as allowed:
        assert allowed


def test_pressure_stops_optional_processes_before_launch(monkeypatch):
    from modules.email_ghunt import enrich_ghunt_email
    from services.email_linkedin_public import _discover_source

    monkeypatch.setattr(memory, "_usage", lambda: (477, 512))
    monkeypatch.setenv("EMAIL_GHUNT_ENABLED", "true")
    monkeypatch.setenv("GHUNT_PYTHON_EXECUTABLE", sys.executable)
    monkeypatch.setenv("GHUNT_SESSION_B64", "e30=")
    monkeypatch.setattr(subprocess, "run", lambda *a, **kw: pytest.fail("Unexpected process"))
    assert enrich_ghunt_email("stub@example.invalid")["status"] == "unavailable"
    assert _discover_source("stub@example.invalid", "GitHub")["status"] == "unavailable"


def test_missing_cgroup_still_caps_concurrent_helpers(monkeypatch):
    monkeypatch.setattr(memory.runtime_diag, "cgroup", Mock(side_effect=OSError()))
    with memory.optional_work() as a, memory.optional_work() as b, memory.optional_work() as c:
        assert a and b and not c
    assert memory._active == 0


def test_large_chunked_reply_is_abandoned_and_closed(monkeypatch):
    monkeypatch.setattr(native, "_resolve_ips", lambda host: ["93.184.216.34"])
    read = []

    class Stream(httpx.AsyncByteStream):
        async def __aiter__(self):
            for i in range(100):
                read.append(i)
                yield b"x" * 65536

        async def aclose(self):
            read.append("closed")

    async def run():
        transport = httpx.MockTransport(lambda req: httpx.Response(200, stream=Stream()))
        async with httpx.AsyncClient(transport=transport) as client:
            with pytest.raises(httpx.RequestError, match="response limit"):
                await native._safe_request(client, "GET", "https://example.invalid/", {})
    trio.run(run)
    assert read[-1] == "closed"
    assert len(read) == native.MAX_RESPONSE_BYTES // 65536 + 2


def test_httpx_info_urls_are_suppressed():
    import app  # noqa: F401
    assert not logging.getLogger("httpx").isEnabledFor(logging.INFO)
