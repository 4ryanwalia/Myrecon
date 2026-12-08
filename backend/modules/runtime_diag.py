"""One-line resource snapshot for the server log.

Render's free plan shows no CPU or memory graphs, and email registration checks
slow down once a container has run for a while. This reads the container's own
cgroup counters and process table so a log line can show which limit is hit.

It never includes an email address, a command-line argument beyond the script
name, or an environment variable. Every read is best effort: a missing file
just leaves that field out, and nothing here can raise.
"""
from __future__ import annotations

import os
from pathlib import Path

_CG = Path("/sys/fs/cgroup")


def _read(path: Path) -> str:
    try:
        return path.read_text().strip()
    except (OSError, ValueError):
        return ""


def _kv(text: str) -> dict:
    out = {}
    for line in text.splitlines():
        parts = line.split()
        if len(parts) == 2 and parts[1].lstrip("-").isdigit():
            out[parts[0]] = int(parts[1])
    return out


def _mb(value) -> int | None:
    try:
        return round(int(value) / 1048576)
    except (TypeError, ValueError):
        return None


def cgroup() -> dict:
    """Memory in MB and cumulative CPU counters for this container."""
    data = {}
    current = _read(_CG / "memory.current")
    if current:  # cgroup v2
        data["mem_mb"] = _mb(current)
        limit = _read(_CG / "memory.max")
        data["mem_max_mb"] = _mb(limit) if limit.isdigit() else limit or None
        stat = _kv(_read(_CG / "memory.stat"))
        data["anon_mb"] = _mb(stat.get("anon"))
        data["file_mb"] = _mb(stat.get("file"))
        cpu = _kv(_read(_CG / "cpu.stat"))
        data["cpu_usage_s"] = round(cpu["usage_usec"] / 1e6, 1) if "usage_usec" in cpu else None
        data["nr_throttled"] = cpu.get("nr_throttled")
        data["throttled_s"] = round(cpu["throttled_usec"] / 1e6, 1) if "throttled_usec" in cpu else None
        data["cpu_max"] = _read(_CG / "cpu.max") or None
    else:  # cgroup v1
        data["mem_mb"] = _mb(_read(_CG / "memory/memory.usage_in_bytes") or None)
        data["mem_max_mb"] = _mb(_read(_CG / "memory/memory.limit_in_bytes") or None)
        cpu = _kv(_read(_CG / "cpu/cpu.stat") or _read(_CG / "cpu,cpuacct/cpu.stat"))
        data["nr_throttled"] = cpu.get("nr_throttled")
        if "throttled_time" in cpu:
            data["throttled_s"] = round(cpu["throttled_time"] / 1e9, 1)
    return {k: v for k, v in data.items() if v is not None}


def processes(limit: int = 12) -> list:
    """Python-ish processes as (script name, RSS MB), largest first."""
    rows = []
    proc = Path("/proc")
    if not proc.is_dir():
        return rows
    page = os.sysconf("SC_PAGE_SIZE") if hasattr(os, "sysconf") else 4096
    for entry in proc.iterdir():
        if not entry.name.isdigit():
            continue
        try:
            argv = (entry / "cmdline").read_bytes().split(b"\0")
            rss_pages = int((entry / "statm").read_text().split()[1])
        except (OSError, ValueError, IndexError):
            continue
        argv = [a.decode("utf-8", "replace") for a in argv if a]
        if not argv:
            continue
        exe = os.path.basename(argv[0])
        # Only the first script-like argument, so no query or secret can appear.
        script = next((os.path.basename(a) for a in argv[1:] if a.endswith(".py") or a.endswith(":app")), "")
        rows.append((f"{exe} {script}".strip()[:40], round(rss_pages * page / 1048576)))
    rows.sort(key=lambda r: -r[1])
    return rows[:limit]


def snapshot() -> dict:
    try:
        data = cgroup()
    except Exception:  # never let diagnostics break a scan
        data = {}
    try:
        data["procs"] = processes()
    except Exception:
        pass
    try:
        data["load"] = [round(x, 2) for x in os.getloadavg()]
    except (OSError, AttributeError):
        pass
    return data
