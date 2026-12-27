"""Colab CPU worker. No server, tunnel, keepalive UI or cloud keys.

One poll loop hands work to a few job threads, so a long scan never holds up a
short one or an email check. Work is only ever pulled from Render. This process uses only a dedicated Render worker token, never Firebase,
Google search or payment credentials. Stop the notebook cell to shut it down.
"""
import getpass
import json
import os
import re
import secrets
import subprocess
import sys
import threading
import time
from urllib.parse import urlsplit

import requests

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from modules.enrichment import ProfileEnricher  # noqa: E402
from modules.profile_details import Collector  # noqa: E402
from services import scan_engine  # noqa: E402


ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EMAIL_TASK = os.path.join(ROOT, "tools", "email_task.py")
# The same reviewed revision Render installs (see backend/requirements.txt).
EMAIL_REQUIREMENT = ("holehe @ git+https://github.com/megadose/holehe.git"
                     "@14da70f588538936b20d238783c5e28a0772a2b3")
# Below the 25 seconds the website waits, so a late answer is never computed.
EMAIL_TASK_SECONDS = 24
# Jobs already running when the session's time is up may still finish.
DRAIN_SECONDS = 25 * 60


class LeaseLost(Exception):
    pass


class WorkerConfigurationError(ValueError):
    pass


class Worker:
    _LABEL = re.compile(r"^[A-Za-z0-9][A-Za-z0-9 ._-]{0,39}$")

    def __init__(self, api_url, token, concurrency=16, worker_label="Colab worker",
                 http=None, on_activity=None, scan_slots=1, task_slots=0):
        parts = urlsplit(api_url)
        if (parts.scheme != "https" or not parts.hostname or parts.username or parts.password
                or parts.query or parts.fragment or parts.path not in ("", "/")):
            raise ValueError("Use the HTTPS origin of your Render API")
        if len(token) < 32:
            raise ValueError("Use a dedicated worker token of at least 32 characters")
        if not isinstance(worker_label, str) or not self._LABEL.fullmatch(worker_label.strip()):
            raise ValueError("Use a short worker label such as 'Worker 01'")
        self.url = api_url.rstrip("/")
        self.token = token
        self.concurrency = max(1, min(32, concurrency))
        self.worker_label = worker_label.strip()
        self.worker_id = secrets.token_hex(16)
        self.http = http or requests.Session()
        self.catalogues = {scope: scan_engine.fingerprint(scope) for scope in ("standard", "full", "extended")}
        self.catalogues["standard:deep"] = scan_engine.fingerprint("standard", True)
        self._presence_recorded = None
        self._on_activity = on_activity
        self.scan_slots = max(1, min(4, scan_slots))
        self.task_slots = max(0, min(4, task_slots))
        self.task_versions = {}
        self._active = {"scan": 0, "task": 0}
        self._lock = threading.Lock()
        self._freed = threading.Event()
        self._stopping = threading.Event()
        self._failure = None

    def note_presence(self, response):
        """Tell the notebook whether Render recorded the operator health check-in."""
        if self._on_activity is not None:
            self._on_activity()
        recorded = response.get("presence_recorded") if isinstance(response, dict) else None
        if recorded is None or recorded == self._presence_recorded:
            return
        self._presence_recorded = recorded
        if recorded:
            print("Live status confirmed for " + self.worker_label + ".")
        else:
            print("Worker connected, but Render could not save its live status. "
                  "Check the Render Firebase configuration and logs.")

    def call(self, action, payload):
        # Redirects are refused so a worker credential never follows another
        # host. Neither response bodies nor exception URLs are logged.
        for attempt in range(3):
            try:
                response = self.http.post(self.url + "/api/scan-worker/" + action,
                    json=payload, headers={"Authorization": "Bearer " + self.token},
                    timeout=(10, 25), allow_redirects=False)
                if response.status_code == 409:
                    raise LeaseLost()
                if response.status_code in (401, 403, 404):
                    raise WorkerConfigurationError(
                        f"Worker configuration was refused (HTTP {response.status_code})")
                if response.status_code == 422:
                    raise ValueError("Worker payload was refused (HTTP 422)")
                if response.status_code == 429 or response.status_code >= 500:
                    if attempt < 2:
                        time.sleep(2 ** attempt)
                        continue
                response.raise_for_status()
                if 300 <= response.status_code < 400:
                    raise ValueError("API redirects are not allowed")
                return response.json()
            except requests.RequestException:
                if attempt == 2:
                    raise RuntimeError("Render could not be reached") from None
                time.sleep(2 ** attempt)

    def execute(self, job):
        if job["fingerprint"] != scan_engine.fingerprint(job["scope"], job["deep"]):
            raise ValueError("Worker bundle does not match the deployed scanner")
        lease = {"job_id": job["id"], "lease_token": job["token"]}
        stop, lost = threading.Event(), threading.Event()
        configuration_error = None

        def renew():
            nonlocal configuration_error
            while not stop.wait(10):
                try:
                    self.note_presence(self.call("heartbeat", lease))
                except WorkerConfigurationError as error:
                    configuration_error = error
                    lost.set()
                    return
                except Exception:
                    lost.set()
                    return

        monitor = threading.Thread(target=renew, daemon=True)
        monitor.start()
        batch, sequence, flushed = [], 0, time.monotonic()
        found, collector = [], Collector(job["scope"], ProfileEnricher(delay=0))
        deadline = {"standard": 120, "full": 300, "extended": 1800}[job["scope"]]
        try:
            for rows in scan_engine.enumerate_batches(job["username"], job["scope"], job["deep"],
                    job.get("names", []), self.concurrency, deadline,
                    lambda: lost.is_set() or self._stopping.is_set()):
                # No binary metadata or arbitrary nested data crosses the wire.
                for row in rows:
                    row.pop("profile_pic_data", None)
                    if row.get("exists"):
                        # The server's own reading of the row, so both sides
                        # rank and enrich exactly the same thing.
                        [seen] = scan_engine.normalise([row], job["username"], job["scope"], job["deep"])
                        found.append(seen)
                        collector.offer(seen)
                batch.extend(rows)
                while len(batch) >= 32:
                    self.call("checkpoint", {**lease, "sequence": sequence, "rows": batch[:32]})
                    del batch[:32]
                    sequence += 1
                    flushed = time.monotonic()
                if batch and (sequence == 0 or time.monotonic() - flushed >= 10):
                    self.call("checkpoint", {**lease, "sequence": sequence, "rows": batch})
                    batch, sequence, flushed = [], sequence + 1, time.monotonic()
                if lost.is_set():
                    raise LeaseLost()
            if self._stopping.is_set():
                raise RuntimeError("Worker is stopping")
            if batch:
                self.call("checkpoint", {**lease, "sequence": sequence, "rows": batch})
            profiles = collector.finish(found)
            if lost.is_set():
                raise LeaseLost()
            self.call("complete", {**lease, "profiles": profiles})
            print("Platform checks uploaded. Render will finish the report.")
        except KeyboardInterrupt:
            try:
                self.call("release", lease)
            except Exception:
                pass
            raise
        except LeaseLost:
            if configuration_error is not None:
                raise configuration_error
            print("Lease ended. The coordinator will handle this job.")
        except Exception:
            try:
                self.call("release", lease)
            except Exception:
                pass
            raise
        finally:
            collector.close()
            stop.set()
            monitor.join(timeout=1)

    def enable_email_checks(self):
        """Install the pinned checker in the background, then offer email checks.

        Scans are taken meanwhile. If anything here fails, this session never
        offers email checks and Render keeps running them.
        """
        def prepare():
            quiet = {"stdout": subprocess.DEVNULL, "stderr": subprocess.DEVNULL}
            try:
                subprocess.run([sys.executable, "-m", "pip", "install", "-q", EMAIL_REQUIREMENT],
                               check=True, timeout=300, **quiet)
                ready = subprocess.run([sys.executable, EMAIL_TASK, "--ready"], check=True, timeout=60,
                                       stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
                version = ready.stdout.strip()
                if not re.fullmatch(r"[a-f0-9]{64}", version):
                    raise ValueError("Unreadable revision")
                self.task_versions = {"email_accounts": version}
                self._freed.set()
                print("Email account checks are ready on this worker.")
            except Exception:
                print("Email account checks stay on Render for this session.")

        thread = threading.Thread(target=prepare, daemon=True, name="email-checks-setup")
        thread.start()
        return thread

    def run_task(self, task):
        """Answer one short task. Its input is never printed, logged or saved."""
        result = None
        try:
            if task.get("kind") == "email_accounts":
                done = subprocess.run([sys.executable, EMAIL_TASK],
                                      input=json.dumps({"email": task["payload"]["email"]}),
                                      stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                      text=True, timeout=EMAIL_TASK_SECONDS, check=True)
                result = json.loads(done.stdout)
        except Exception:
            # An empty answer tells Render to run the checks itself, now.
            result = None
        self.call("task-done", {"task_id": task["id"], "lease_token": task["token"], "result": result})

    def _start(self, kind, work, item):
        def body():
            try:
                work(item)
            except (LeaseLost, RuntimeError):
                print("A job was handed back to Render.")
            except BaseException as error:  # surfaced by the poll loop
                self._failure = self._failure or error
            finally:
                with self._lock:
                    self._active[kind] -= 1
                self._freed.set()

        with self._lock:
            self._active[kind] += 1
        threading.Thread(target=body, daemon=True, name="worker-" + kind).start()

    def _room(self):
        with self._lock:
            return (self.scan_slots - self._active["scan"],
                    self.task_slots - self._active["task"] if self.task_versions else 0)

    def _wait_for_jobs(self, seconds):
        until = time.monotonic() + seconds
        while any(self._active.values()) and self._failure is None and time.monotonic() < until:
            self._freed.clear()
            if any(self._active.values()):
                self._freed.wait(1)

    def run(self, duration_minutes=600):
        duration = max(1, min(600, duration_minutes))
        end = time.monotonic() + duration * 60
        print("CPU worker started for up to " + str(duration) + " minutes. "
              "Colab may end the runtime earlier. Stop the cell to disconnect.")
        retry_in = 10
        try:
            while time.monotonic() < end:
                if self._failure is not None:
                    raise self._failure
                self._freed.clear()
                scan_room, task_room = self._room()
                if not scan_room and not task_room:
                    self._freed.wait(5)
                    continue
                # A poll cannot learn that a slot freed up after it was sent,
                # so keep polls short while anything is full.
                everything = scan_room and (task_room or not self.task_versions)
                try:
                    polled = time.monotonic()
                    request = {"worker_id": self.worker_id,
                        "worker_label": self.worker_label, "catalogues": self.catalogues,
                        "protocol": scan_engine.PROTOCOL,
                        "slots": self.scan_slots, "accept": ["scan"] if scan_room else [],
                        "task_free": task_room, "tasks": self.task_versions,
                        "wait_seconds": min(10 if everything else 2, max(0, end - time.monotonic()))}
                    response = self.call("claim", request)
                    self.note_presence(response)
                    job = response.get("job")
                    task = response.get("task")
                    if job:
                        print("Running a " + job["scope"] + " scan.")
                        self._start("scan", self.execute, job)
                    if task:
                        print("Running an email account check.")
                        self._start("task", self.run_task, task)
                    # Render already waited for work during a long poll. Pause
                    # only when it answered at once with nothing to do.
                    if not job and not task and time.monotonic() - polled < 1:
                        time.sleep(min(2, max(0, end - time.monotonic())))
                except RuntimeError:
                    self._presence_recorded = None
                    print("Render is temporarily unavailable; retrying while this session remains active.")
                    time.sleep(min(retry_in, max(0, end - time.monotonic())))
                    retry_in = min(90, retry_in * 2)
                else:
                    retry_in = 10
            if any(self._active.values()):
                # Still finishing jobs, but taking no more. Say so now, or
                # Render would keep leaving new work for this worker.
                try:
                    self.call("stopped", {"worker_id": self.worker_id})
                except Exception:
                    pass
                self._wait_for_jobs(DRAIN_SECONDS)
            if self._failure is not None:
                raise self._failure
        finally:
            # Whatever is still running goes back to Render, not to waste.
            self._stopping.set()
            failure, self._failure = self._failure, None
            self._wait_for_jobs(15)
            self._failure = failure
            try:
                self.call("stopped", {"worker_id": self.worker_id})
            except Exception:
                pass
            self.http.close()
            self.token = ""
            print("Worker stopped. New scans use Render's bounded fallback.")


if __name__ == "__main__":
    url = input("Render API origin (https://...): ").strip()
    credential = getpass.getpass("Dedicated worker token (not saved): ").strip()
    worker = Worker(url, credential)
    credential = ""
    worker.run()
