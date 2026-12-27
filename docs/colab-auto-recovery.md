# Colab CPU recovery from the existing Render service

Status: opt-in; disabled unless explicitly enabled and authorized. Included
compute units are consumed, but this code never purchases units or upgrades a
plan. Existing scan fallbacks remain in place. This is best-effort recovery,
not uninterrupted hosting or zero startup time.

## Verified account context (2026-11-08)

Colab Settings > Subscription recognizes Google AI Pro. Resources showed 393.3
available compute units and approximately 0.08 units/hour for one standard CPU
runtime. This is one observed rate, not a fixed price or guaranteed entitlement.
Storage capacity alone does not establish compute entitlement. Promotional
Google AI trials may not include Colab compute benefits.

## Behavior

`wsgi.py` starts a supervisor only when `COLAB_AUTO_RECOVERY_ENABLED=true`,
RTDB-backed worker coordination is available and Google credentials are configured.
The supervisor shares the existing Render service; no second free service or
paid Render worker is created. By default it manages two independent Colab
CPU workers. Each has a transactional 120-second RTDB lease that excludes
duplicate controllers across overlapping deploys. The lease is renewed every
40 seconds. If a renewal fails, only the affected controller is terminated.

The child uses google-colab-cli 0.7.5 in a separate virtual environment. It
checks for a positive included compute-unit balance, requests standard CPU
only, and sends the matching source-only worker bundle plus dedicated worker
token to Colab. Firebase, payment, search and Google OAuth credentials are
never sent to the worker. The controller suppresses provider error bodies,
remote source and CLI execution histories because they can contain secrets.
The private Worker Console shows each worker's recovery stage and next
scheduled retry. The token-authenticated recovery endpoint reads the same
in-memory status. Only allowlisted child stage changes are logged.

Separate stable notebook identities let each controller reclaim only its own
orphaned assignment. Recovery for one worker leaves the other worker running.
After a session ends, it releases its assignment and retries with backoff.
Startup has a three-minute timeout and a running worker has a five-minute
activity timeout, both checked at the lease interval. The managed worker
reports activity from existing claim and heartbeat responses. During a Render
outage the same session backs off between attempts, up to 90 seconds, and
reports that it is still alive. Repeated Colab failures back off up to 15
minutes. An empty compute balance waits 30 minutes. Invalid Google or worker
authorization stops retries until the service restarts with corrected
credentials. The worker still has its ten-hour execution limit and the
controller process is bounded to eleven hours.

When Colab is polling, its requests provide real inbound Render traffic. If
both services are stopped, the existing `Keep API Awake` GitHub workflow can
wake Render via `/api/health`; a real user request can do the same. GitHub
schedules can be delayed or disabled, and Render can suspend free services at
its usage limit. The coordinator falls back to Render while the worker
recovers, as long as Render is available.

## Several jobs per worker (27 Dec 2026)

Each worker keeps one poll loop and hands work to job threads: up to two scans
and two email account checks at once (`SCAN_SLOTS`, `TASK_SLOTS` in
`tools/colab_controller.py`). Colab bills connected time, so this does not
change the compute units used.

- **Room.** A poll reports free slots. Render keeps the latest report in
  memory (`core/worker_tasks.py`) and leaves a new scan to a worker with a free
  slot for up to 20 seconds. If every worker is full it waits 10 seconds for a
  Quick scan, 30 for Standard and 180 for Extended, then runs the scan itself.
  With no live worker it starts at once.
- **Extended scans** leave a worker's last slot to shorter scans for the first
  minute, and Render leaves them for 180 seconds while any worker is alive.
- **Lost workers.** A Colab worker that is silent for 45 seconds loses its scan
  to another worker or to Render. The user keeps the platforms already checked
  and is charged once.
- **Email account checks** run in their own process on the worker
  (`tools/email_task.py`). The address travels only in the authenticated
  request and response bodies and is never logged or stored. If no worker picks
  the check up in 3 seconds, answers in 25, or gets an answer from at least
  70% of the services, Render runs the checks itself. If a worker had already
  begun, Flipkart is reported as unavailable instead of being asked again,
  because it sends the person a code, and Render keeps the next ten minutes of
  email checks for itself. The response says
  `"ran_on": "worker"` when a worker's answer was used. Set
  `SCAN_WORKER_EMAIL_CHECKS=false` on Render to switch this off.
- **Accuracy.** Some services answer differently per network. After changing
  where checks run, compare `/api/email/accounts` for reserved `example.com`
  addresses and for random ones: random addresses must never show `found`.
- **Restarts.** Session lengths are 600, 560 and 520 minutes, so workers started
  together by a deploy do not all restart together. A session that ends
  normally is replaced after 5 seconds.
- **Profile details.** The worker fetches bios, pictures and counts for the 18
  strongest matches while it scans and sends them with the finished scan
  (`modules/profile_details.py`). Render checks them against a fixed list of
  fields and fetches only what is missing. The public commit lookup needs
  Render's GitHub token, so Render starts it during the scan. Both live and die
  with their scan; nothing is cached.
- **Still on Render:** sign-in, allowances, payments, lookups that need a
  secret key, short DNS, WHOIS and IP lookups, Deep Search and putting the
  final report together. `scan-finalize` log lines show `details=` (profiles
  with something new / profiles the worker looked at), the wait before that
  step and how long it took.

## Activation

1. Deploy this code using the existing `bash tools/build-render.sh` build command
   and `gunicorn wsgi:app --workers 1 --threads 16 --timeout 120 --bind 0.0.0.0:$PORT`.
   Do not use Gunicorn `--preload` (the supervisor starts in the worker).
2. Obtain explicit approval for persistent Colab account access on Render.
   In a local environment with `tools/requirements-colab-controller.txt` installed,
   run `python backend/tools/authorize_colab_controller.py --output output/private/colab-authorized-user.json`.
   Complete Google's consent with the Google AI subscriber account. The helper
   requests only user email and Colab management scopes, not Drive, Gmail or
   Cloud Platform access. Do not put auth codes, tokens or generated JSON in chat.
3. Put that JSON into Render's secret environment variable
   `COLAB_GOOGLE_CREDENTIALS_JSON`. The refresh token lets Render obtain new Google
   access tokens after the computer is off. Keep this secret out of Git, logs,
   notebooks and frontend responses.
4. Keep `SCAN_OFFLOAD_ENABLED=true` and the existing `SCAN_WORKER_TOKEN`. Set
   `COLAB_AUTO_RECOVERY_ENABLED=true` and `COLAB_AUTO_RECOVERY_WORKERS=2`.
   Optionally set `COLAB_API_ORIGIN` to the HTTPS API origin (defaults to
   `https://myrecon.onrender.com`). Redeploy.
5. Verify `Auto CPU worker`, `Auto CPU worker 2` and `Auto CPU worker 3`
   appear live in the private Worker Console. All three take general work.
   Google may refuse the third: the log then shows `code 69` for one slot,
   which retries every 15 minutes and takes over whenever another session
   ends. Set `COLAB_TWIN_WORKER=false` (the old name) to drop slot 3. Run an
   authorized test scan. Terminate only the managed runtime and verify a new
   runtime appears and checks in without browser interaction. Verify one scan
   allowance, checkpoint recovery, Render memory and fallback behavior.
6. Verify again after closing the browser and with the local computer off.
   Mocked tests and a manually restored notebook do not prove these outcomes.

Set `COLAB_AUTO_RECOVERY_WORKERS=1` to return to one worker, or set
`COLAB_AUTO_RECOVERY_ENABLED=false` to disable recovery, and redeploy. Stop
the retired runtime in Colab as well because it can keep executing until
its ten-hour limit. Remove the Render
credential and revoke the Google authorization when no longer needed. Changing
`SCAN_WORKER_TOKEN` changes the managed notebook identity, so stop the prior
managed assignment before rotating it.

## Sources

- [Colab API/automation](https://github.com/googlecolab/google-colab-cli)
- [Colab limits and Google AI benefits](https://research.google.com/colaboratory/faq.html)
- [Render free instance limits](https://render.com/docs/free)
