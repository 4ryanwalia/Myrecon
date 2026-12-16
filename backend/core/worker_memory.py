"""Memory housekeeping for the single, long-lived Gunicorn worker."""
from contextlib import contextmanager
import ctypes
import gc
import logging
import os
import sys
import threading
import time

from modules import runtime_diag

log = logging.getLogger("myrecon.memory")
_trim = None
_maintenance = threading.Lock()
_last_collection = 0.0
_admission = threading.Lock()
_active = 0

# Typical short-lived Python helpers used 36-57 MiB in Render's process
# snapshots. Budget for startup, plus room for the web worker to serve traffic.
_HELPER_MB = 80
_RESERVE_MB = 24


def configure_allocator():
    """Run after fork, before the worker starts its request and scan threads."""
    global _trim
    if sys.platform != "linux":
        return
    try:
        libc = ctypes.CDLL(None)
        if not hasattr(libc, "gnu_get_libc_version"):
            return
        trim = libc.malloc_trim
        trim.argtypes = [ctypes.c_size_t]
        trim.restype = ctypes.c_int
        _trim = trim
        # glibc M_ARENA_MAX. A CPU-limited container can see many host CPUs,
        # otherwise leaving a large number of mostly idle heaps after a burst.
        if not os.getenv("MALLOC_ARENA_MAX"):
            libc.mallopt.argtypes = [ctypes.c_int, ctypes.c_int]
            libc.mallopt.restype = ctypes.c_int
            if not libc.mallopt(-8, 2):
                log.warning("Could not limit worker allocator arenas")
    except (AttributeError, OSError):
        log.warning("Worker allocator controls unavailable")


def _usage():
    try:
        stats = runtime_diag.cgroup()
        limit = stats.get("mem_max_mb")
        if isinstance(limit, int) and limit > 0:
            # File cache can be reclaimed. Include anonymous and kernel usage.
            return max(0, stats["mem_mb"] - stats.get("file_mb", 0)), limit
    except Exception:
        pass
    return None, None


def _rss_mb():
    with open("/proc/self/statm", encoding="ascii") as stat:
        pages = int(stat.read().split()[1])
    return round(pages * os.sysconf("SC_PAGE_SIZE") / 1048576)


def reclaim():
    """Collect cycles and return unused pages without restarting active jobs."""
    global _last_collection
    if _trim is None or not _maintenance.acquire(blocking=False):
        return
    try:
        now = time.monotonic()
        if _last_collection and now - _last_collection < 30:
            return
        before = _rss_mb()
        if before < 112:
            return
        _last_collection = now
        gc.collect()
        _trim(0)
        after = _rss_mb()
        if before - after >= 8 or after >= 200:
            used, limit = _usage()
            log.info("memory-trim rss_mb=%s after_mb=%s working_mb=%s limit_mb=%s",
                     before, after, used, limit)
    except Exception as exc:
        log.warning("Worker memory cleanup unavailable (%s)", type(exc).__name__)
    finally:
        _maintenance.release()


def _monitor():
    ticks = 0
    while True:
        time.sleep(30)
        reclaim()
        ticks += 1
        if ticks % 20 == 0:
            log.info("memory-monitor working_mb=%s limit_mb=%s", *_usage())


def start_monitor():
    if _trim is not None:
        log.info("memory-monitor started rss_mb=%s working_mb=%s limit_mb=%s",
                 _rss_mb(), *_usage())
        threading.Thread(target=_monitor, name="memory-trim", daemon=True).start()


def _reserve():
    global _active
    with _admission:
        if _active >= 2:
            return False
        used, limit = _usage()
        # Reserve even for an admitted helper whose interpreter hasn't yet
        # started. Simultaneous requests must not spend the same headroom.
        if limit is not None and used + (_active + 1) * _HELPER_MB + _RESERVE_MB > limit:
            return False
        _active += 1
        return True


@contextmanager
def optional_work():
    """Share a single budget across optional email subprocesses and native work."""
    global _active
    admitted = _reserve()
    if not admitted:
        reclaim()
        admitted = _reserve()
    try:
        if not admitted:
            log.info("memory-budget optional work skipped working_mb=%s limit_mb=%s", *_usage())
        yield admitted
    finally:
        if admitted:
            with _admission:
                _active -= 1
