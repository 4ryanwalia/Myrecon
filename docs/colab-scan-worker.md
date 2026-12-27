# Colab primary scan worker with Render fallback

Status: implementation is opt-in and disabled by default. Local tests are not
proof of Colab availability, Firebase quotas or production crash prevention.

## What moves

Standard, Full and Extended username platform checks run on a manually started
CPU notebook when it claims a job first. Render keeps authentication, scan
allowances, payment keys, optional Google search, enrichment, exposure checks,
report assembly and history. Other lookup tools and on-device Android scanning
are not moved by this change. No Firebase or payment credential enters Colab.

Render gives a fresh, idle worker with a matching catalogue up to 30 seconds
to claim a queued job (20 seconds by default, bounded by the configured worker wait). If no such
worker is available, Render can claim the job immediately on its next coordinator
pass, normally within two seconds when its heavy-work slot is free. One Render
fallback runs the same platform checks with eight active probes. Worker presence
is advisory; atomic leases prevent duplicate execution. Queue contention,
database latency and a sleeping Render instance can still delay startup. A disconnected Colab attempt loses its lease after 90 seconds. Render
then resumes the committed platforms; probes in the last unsaved batch can be
repeated. Late results from the previous lease are refused. A notebook exception
releases its job for immediate fallback. Render also performs finalization one
job at a time, sharing the heavy-work slot with Deep Search.

This is not a 24-hour Colab hosting service. Start the notebook manually, use CPU
only, and respect session/compute limits. There are no tunnels, public notebook
servers, simulated browser interactions or attempts to evade Colab idle limits.
Google's policies distinguish interactive compute and paid compute-unit access
from unrelated web-service hosting. Confirm the intended workload fits your
account's current terms before enabling public traffic:
[Colab FAQ](https://research.google.com/colaboratory/faq.html).

Open the current notebook, use **Runtime > Run all** and enter the
dedicated token in the hidden prompt. The worker starts as part of that flow and
runs for up to 600 minutes (10 hours). This is the worker's own duration, not a
guarantee of Colab availability. Temporary failures to reach Render while polling
the queue are retried within that same duration; invalid credentials still stop
the worker. No dummy workload, automatic Colab reconnection or idle-limit bypass
is used. A new Google runtime still requires setup and manual startup.

Closing the Colab tab can make its UI show **Connect** when you return. That
button attaches the browser to a Colab runtime; it is not MyRecon's live-status
signal. If the final worker cell is still running after reconnecting, it continues
to poll Render. If Colab ended the runtime, choose **Connect** and run all cells
again. A successful poll prints `Live status confirmed for Worker 01.` in a
current numbered notebook. The Worker Console should show that label as
`idle`, `busy` or `recovering` within about 20 seconds.

## 1. Prepare Render

Deploy the matching backend code with this effective start command:

```text
gunicorn wsgi:app --workers 1 --threads 16 --timeout 120 --bind 0.0.0.0:$PORT
```

Do not copy the existing Firebase, Google, PayPal, Razorpay or other provider
secrets into the notebook. Keep the existing `FIREBASE_SERVICE_ACCOUNT`,
`FIREBASE_DB_URL`, authentication and billing settings on Render. The production
worker queue refuses to run against the development memory store. `/web` must
remain denied to browser/Firebase clients; the worker accesses it only through
the authenticated Render endpoints.

Generate a new random worker token of at least 32 characters using your password
manager or `secrets.token_urlsafe(48)` locally. Enter it as `SCAN_WORKER_TOKEN` in
Render's secret environment settings. Do not commit it, paste it into chat, save
it in notebook code or share notebook outputs containing it.

Set these non-secret values:

```dotenv
SCAN_OFFLOAD_ENABLED=true
FULL_SCAN_SLOTS=1
SWEEP_CONCURRENCY=8
SCAN_JOB_LIMIT=8
SCAN_LEASE_SECONDS=90
SCAN_WORKER_WAIT_SECONDS=20
SCAN_JOB_TTL_SECONDS=86400
SWEEP_FULL_DEADLINE_SECONDS=300
SWEEP_EXTENDED_DEADLINE_SECONDS=1800
```

Offloaded admission is transactional and idempotent for a given request ID,
identity and scan parameters. Retrying with a new request ID is a new scan.
If temporary job data has expired but its billing receipt remains, replaying
that request returns 410; it cannot reuse the receipt for another execution.
An interrupted database write after charging retains the admitting job for
recovery by a retry or coordinator maintenance.
The eight-job bound counts all unfinished jobs, including reports awaiting
Render enrichment. Five idle workers do not guarantee eight free admission
slots. The private Worker Console reports the separate queue phases and
remaining capacity. Render prepares completed worker reports before starting
fallback enumeration, while keeping one heavy-work slot.
Queued jobs from an older engine revision are restarted under the same job
identity and admission receipt after any old lease expires. Incompatible
checkpoints are discarded; the restart does not charge another scan credit.
Healthy leases survive periodic maintenance. Unleased work with no update for
an hour expires, and a failure to save one report or refund cannot block the
other jobs from advancing.
Final failed/cancelled jobs refund an account's reservation once. Guests retain
the existing daily-counter behavior. Cached Extended reports retain the existing
policy: require an available credit without consuming it.

Update the frontend at the same rollout so its longer scan timeout and safe GET
reconnect support are available. Deploy the accompanying privacy disclosure
before enabling external processing. Keep the flag false until deployment and
configuration are ready.

## 2. Build the matching notebook and bundle

From the repository root:

```text
python backend/tools/build_colab_bundle.py
```

The output is in `output/colab-worker/`:

- `MyRecon CPU Scan Worker.ipynb`
- `myrecon-colab-worker.zip`
- `SHA256.txt`

The generated notebook embeds that ZIP and verifies its hash before extraction.
The separate ZIP remains available for inspection; uploading it to Colab is no
longer required. The allowlisted ZIP includes only the scanner engine, fixed platform catalogues,
network guard and worker client. It excludes `.env`, service accounts, repository
history, payments and server configuration. The notebook checks the ZIP's hash
before extracting it. Rebuild both files whenever the scanner changes; a worker
with a different engine/catalogue fingerprint will not receive jobs. Worker and
server use the same fingerprint despite Windows/Linux line-ending differences.

## 3. Start Colab

1. Upload/open the notebook in your existing signed-in Colab account.
2. Select **Runtime > Change runtime type > CPU**. No GPU is useful here.
3. Run the dependency cell and the CPU/RAM diagnostics.
4. Run the bundle verification cell. The matching worker ZIP is embedded in
   the notebook and extracted automatically, including in a fresh runtime.
5. In the worker cell enter your Render API origin, for example
   `https://myrecon.onrender.com`. No path, token or query string belongs in it.
6. Enter the dedicated worker token in the hidden prompt. The token is held in
   runtime memory and is not inserted into the notebook source or outputs.
7. Leave the worker cell executing during this manually started session. It
   runs one scan at a time unless started with more `scan_slots`, and defaults
   to 16 concurrent platform probes per scan. Its `Live status confirmed` line
   means Render recorded the health check-in.
8. Stop the cell to disconnect; interrupted work is released when possible and
   otherwise recovered after lease expiry. Restart manually for another session.

You may save the notebook and ZIP in a private Drive folder for later reuse.
Current generated notebooks include the ZIP, so starting on a phone requires
no session-storage upload. Older notebooks still require a manual upload until
replaced with the current generated version.
The notebook does not require granting access to your entire Drive. Drive
stores the files; the Colab VM performs the work. Data transfer and Firebase
usage still have quotas even when your Colab compute is included in AI Pro.

## 4. Verify the full path

Start with one known Standard scan, then Full and Extended on an account with
allowance. Check:

- Colab claims the job and upload acknowledgements succeed.
- The public stream shows progress, found cards and a final report.
- The report's platform count and uncertainty match the scanner evidence.
- Guest Full reports reveal only the public catalogue preview.
- Paid credits and free allowances change only once per job.
- Signed-in reports appear in history once, including after reconnect/restart.
- Render's effective command has one process; CPU, memory and other lookups
  remain usable while Colab works.

Then stop the Colab worker during an Extended scan after progress has uploaded.
Verify Render resumes the same job after lease expiry, preserves committed
checks and does not charge it again. Test Colab absent from the start, a dropped
browser stream, Render restart, explicit cancellation and a failed provider.
Compare real elapsed time and coverage before claiming any speed improvement.
Cloud provider IP ranges can change which platforms block or answer a request.

## Recovery API

The first NDJSON event for an uncached offloaded scan is:

```json
{"type":"job","job_id":"<opaque id>","resumable":true}
```

Existing POST bodies may include a random `request_id` (16 to 80 letters,
digits, hyphens or underscores). The website generates one automatically and
reconnects once to the same job after a dropped stream. Other clients can use:

- `GET /api/username/jobs/<id>` for status and the completed report.
- `GET /api/username/jobs/<id>/stream` to replay progress/checkpoints and wait.
- `DELETE /api/username/jobs/<id>` for explicit cancellation.

Signed-in access requires the same Firebase user. Guest access is bound to the
same resolved IP and an unpredictable job ID; changing networks can prevent
guest resume. Closing a tab does not cancel or refund a running job. Signed-in
users can reopen the completed report from history. The frontend does not start
a new charged scan automatically when a reconnect fails.

## Limits and rollback

- Eight admitted jobs at once by default; excess requests receive 429 before
  admission. Configure no more than eight so HTTP worker requests retain room.
- At most 256 retained jobs in the dispatcher; cleanup removes terminal jobs
  after the configured 24-hour retention when the coordinator next runs.
- Unleased unfinished jobs with no update for one hour expire; failed account reservations are
  refunded. Render fallback may queue or produce a partial report under load.
- Full/Extended deadline omissions remain `unknown`, with `coverage.unchecked`
  and `partial=true`; they are never cached as a complete scan.
- Billing receipts are retained for two days and cleaned during subsequent
  admission. Signed-in history follows the existing newest-50-report policy.
- Persistent checkpoints, identifiers and temporary results live in the
  server-managed Firebase database. The notebook does not write scan data to
  Drive automatically or log queried usernames.
- There is no promise of unlimited free capacity, guaranteed performance or
  zero crashes. Durable fallback reduces dependency on a Colab session.

To roll back, set `SCAN_OFFLOAD_ENABLED=false` on Render and stop the notebook.
New requests use the original API paths with the reduced Render concurrency.
Existing offloaded jobs are retained but stop progressing until the coordinator
is re-enabled, so finish/cancel them before rollback where possible.

## Worker health alerts and phone app

The queue sees an idle worker every time its notebook polls for a job. Each
numbered notebook sends its label and a random runtime instance ID, so the
server can distinguish a ready worker from one that has stopped reporting. A
worker is shown as `unreachable` after 30 seconds without contact and `offline`
after 180 seconds. `Offline` means Render has not heard from that notebook; it
does not claim why Google ended or disconnected the runtime.

When rebuilding a numbered notebook, preserve its label. For example:

```text
python backend/tools/build_colab_bundle.py --output output/colab-worker/five-worker-pool --worker-label "Worker 01" --notebook-name "MyRecon CPU Worker 01.ipynb"
```

Rebuild and replace each numbered notebook in Drive when the scanner changes;
each notebook contains the matching shared ZIP. Do not run two active notebooks
with the same label.

Set the following additional Render settings after deploying this version:

```dotenv
# Generate separately from SCAN_WORKER_TOKEN. It may read only redacted worker status.
SCAN_WORKER_STATUS_TOKEN=<new random value with at least 32 characters>
SCAN_WORKER_OPERATOR_EMAIL=<the Google email allowed to use the console>
SCAN_WORKER_LAUNCHER_URL=<the private Apps Script launcher https URL>
SCAN_WORKER_FRESH_SECONDS=30
SCAN_WORKER_OFFLINE_SECONDS=180
```

Do not put `SCAN_WORKER_STATUS_TOKEN` in a notebook, browser JavaScript, or
chat. It is intentionally different from the token that lets a Colab worker
claim jobs.

For an alert while the phone app is closed, add
[`worker-health-monitor.gs`](worker-health-monitor.gs) to the existing private
Apps Script project. In **Project Settings → Script properties**, add:

```text
MYRECON_SCAN_STATUS_TOKEN  = the same separate Render status token
MYRECON_ALERT_EMAIL        = the inbox that should receive the alert
```

Run `installWorkerHealthMonitor()` once and approve Apps Script's Mail and
external-request permissions. It polls every five minutes, emails once when a
previously live worker becomes `offline` or `stopped`, and emails once when it
recovers. Enable notifications for that inbox on the phone. Run
`sendWorkerHealthTest()` to verify delivery. The first health check records the
baseline without sending false alerts for replacement notebooks you have never
started.

The installable private console is served at `/worker-console/` on the MyRecon
site. Sign in with the configured Google account; Render verifies that Firebase
identity before it returns any worker status or the private launcher URL. On
Android Chrome, use **Install app** when it appears. On iPhone, use Safari's
**Share → Add to Home Screen**. The PWA shell is public static code, but it
contains no worker token, notebook URL, status data, or private Drive content;
those are returned only after the configured owner account is verified.


## November 13 bandwidth conservation

Render Metrics showed 3.94 GB this month: 3.82 GB service-initiated and
124 MB HTTP responses. Workspace Billing independently confirmed the same 3.94 GB total.
At most 1.06 GB of the 5 GB workspace allowance remained at that observation.
Through November 30, aim below 50 MB/day across the workspace to retain a buffer.
This is an operating target, not an enforced cap or a guarantee.

Worker presence now transacts only the individual RTDB child instead of
uploading every retained worker on each heartbeat. Idle updates remain limited
to once per ten seconds. New notebook bundles request a bounded ten-second
long poll, checking the in-memory queue every half second without database
traffic; four waiting workers at most can occupy HTTP threads. Legacy notebooks
remain compatible. The managed Colab session picks up the new bundle on restart.
A healthy matching idle worker receives the configured pickup window (default
20 seconds, capped at 30); unavailable workers still allow immediate bounded
Render fallback so a Colab outage does not silently strand admitted scans.
Authentication, billing, report finalization and other lookup types remain on
Render. The queue already keeps scan payloads in process memory, not RTDB.

Check Render Metrics > Outbound Bandwidth and workspace Billing after a full
24-hour window. Colab availability and customer traffic vary; these changes
cannot promise that the remaining allowance lasts until the reset.

### Idle heartbeat bandwidth

Unchanged idle presence renewals now write only `last_seen_at` to the worker's
RTDB child. These writes are throttled to half the worker freshness window,
with a 20-second cap. On the default 30-second freshness window, the write
throttle is 15 seconds. A full conditional presence transaction runs every sixty
seconds, on metadata changes, and on state transitions. Failed renewals do not
advance the cache, so the next claim retries. Timestamp-only writes avoid
the ETag read and repeated catalogue-hash upload.
Job polling, pickup windows, active lease heartbeats, scan concurrency and
catalogue coverage are unchanged. Existing notebooks benefit immediately.
Actual monthly savings depend on worker uptime and other outbound traffic.
