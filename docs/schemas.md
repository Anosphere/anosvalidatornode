> FROZEN on 2026-12-02. Nothing is added to this file and nobody keeps it up. It tells what was planned and built until that day. Where it and the code differ, the code is right: read the code, its comments and README.md.

# doormansoftware: design record

## 1. Doorman build 1 (2026-10-27)

Built 2026-10-27 straight from
`~/Desktop/Z-TestNet/forclaude/doorman-build-1-code-ready.md` (FINAL,
decided in its planning chat), as a new repo next to anossoftware and
keyholdersoftware in the testnet tree. One edit outside it: step 3 of
the operator guide (then anossoftware's `docs/operator-guide.md`, since moved
to `guides/operator-guide.md` beside the repos) became the Network section. Nothing
about the protocol, the tables, the routes that carry traffic, the worker's
code or the wallet changed. No check ran but `node --check` on each
JavaScript file and `npm install` once, for the lock file: the first boot on
the doorman VM is the test.

### 1.1 The decisions, as they apply to the code

- **What the doorman is.** A second VM per operator with the static
  external IP. nginx terminates TLS on 3000 and 3200
  (`deploy/nginx/doorman.conf`) and proxies to one Node process with two
  listeners on 127.0.0.1, 8000 and 8200 (`src/server.js`,
  `src/door/door.js`), each a door in front of one worker port. A door
  checks shape, size and signatures against its route table
  (`src/doors/`), forwards the original bytes to `WORKER_IP:<port>` and
  relays the answer (`src/door/forward.js`). The worker has no external IP
  and reaches the internet through the doorman's NAT (`deploy/nftables.conf`,
  `deploy/sysctl-doorman.conf`).
- **Signature checks at the door.** Every signed field must decode as a
  signature of its algorithm and length (`src/checks/signed-request.js`,
  `account-signatures.js`). Cryptographic verification only for the two
  kinds the door has keys for: validator-to-validator messages against the
  registry copy (`checks/validator-messages.js`) and create-account, whose
  keys are in its own payload (`checks/create-account.js`). Transfers,
  follow-ups and signed reads pass after shape, size and decoding
  (`checks/transfers.js`, `follow-ups.js`, `reads.js`); the keyholder's
  port is shape and size only (`checks/keyholder.js`). Every shape function
  is the worker's, copied as it stood on 2026-10-27, with the worker's
  reason strings.
- **Certificates.** IPs, no DNS names. acme.sh 3.1.6 from a git clone as
  root, Let's Encrypt IP certificates on the `shortlived` profile, renewed
  by acme.sh's own cron with `--days 3`, HTTP-01 through the webroot
  `/var/www/acme` on port 80 (`deploy/nginx/doorman-acme.conf`). The key
  is root's, 0600, pre-created empty by the install script; the chain is
  world-readable and the health reads its expiry. The nginx config carries
  no IP, so it is the same on every doorman. A failed renewal shows as
  `degraded` health once under 2 days are left.
- **The registry copy and the allowlist.** `network/testnet.registry.json`
  is anossoftware's file byte for byte, committed in both repos.
  `src/registry/registry.js` reads it once at import with the validator's
  shape checks and messages, no own-row check, plus one of its own: every
  active row's url host is an IPv4 literal. It exports the validators (key
  as a 33-byte Buffer), the doorman IPs, the active count and the
  validator's hash (SHA-256 of the canonical JSON of the rows ordered by
  id, each `{ id, publicKey, url, active }`), so a doorman and a worker
  with the same rows answer the same hash. The allowlist is those IPs plus
  `ALLOWLIST_IPS`, shipped `<fill in>` and filled by us with the wallet
  proxy servers' public IPs.
- **No anti-spam challenge now.** Rate limits, body caps and fail2ban; a
  proof-of-work token is testnet-month work.
- **nginx for TLS, caps, timeouts, the access log and the ACME path; the
  limiter in Node** (`src/limit/rate-limit.js`), since the allowlist is
  dynamic. fail2ban reads nginx's access log (`deploy/fail2ban/`).
- **Body caps per route.** Port 3000: 96 KB for `/create-account` and
  `/transaction-approval`; 64 KB for the other ten wallet submission
  routes, `/attachment-approval` and both proof routes; 16 KB for the seven
  signed reads; 4 KB for `/ready-announcement` and the five public reads,
  `/list-dao-stakes` (section 6), `/list-fund-proposals` and
  `/get-fund-proposal` (section 7) and `/list-fund-payments` and
  `/confirm-transaction` (section 12); 256 KB for `/official-list` and
  `/final-declaration`. Port 3200: 32 KB for every route. nginx caps each
  port at its largest route (256k, 32k); the door caps per route with
  `express.raw`, answering 413 `request body too large` either way.
- **Rates.** Per source IP and per port, a bucket of 20 refilled at 5 per
  second; over it 429 `too many requests` with `Retry-After: 1`, no log
  line. fail2ban: 20 answers of 429 within 60 seconds ban the IP 10
  minutes on all ports (`nftables-allports`); the sshd jail is off. nginx
  timeouts 10 s headers and body, 15 s keep-alive, 5 s connect, 60 s send,
  600 s read; the door's forward has the same 600 s cap
  (`WORKER_TIMEOUT_SECONDS`), the health fetch 5 s.
- **The NAT.** IP forwarding on the doorman, a VPC route for `0.0.0.0/0`
  with the doorman as next hop for instances tagged `worker`, an nftables
  masquerade for the private ranges. The forward chain drops everything
  but established traffic and the private ranges. Firewall and route are
  the operator guide's Network section; not Cloud NAT.
- **The egress cap.** A named quota `egress-month` of 102400 mbytes in a
  postrouting rule for every packet to an address outside the private, the
  link-local and the IAP ranges, dropping once over; the timer
  `doorman-quota-reset.timer` resets it at 00:05 on the 1st. SSH through
  IAP and the worker path survive a trip.
- **Logs.** nginx's combined access log at `/var/log/nginx/doorman-access.log`,
  rotated by Debian's logrotate; the door logs its boot lines and one line
  per refusal (`refused <ip> <method> <path> <status>: <reason>`) and per
  502 or 504 (`worker <port> <message>`), nothing for a forwarded request
  or a 429.
- **Health.** `GET /health` on both ports, answered by the door: version,
  registry hash and active count, certificate expiry (`notAfter`,
  `daysLeft`), the worker's `/health` JSON embedded (`src/door/health.js`).
  `ok` 200 when the worker answered 200 and `daysLeft > 2`, else `degraded`
  503.
- **Units.** `deploy/doorman.service`, the validator unit's twin (user
  `doorman`, `/opt/doorman/doormansoftware`, `/usr/bin/node` with the two
  env files, `ProtectSystem=strict`); the rest are system packages' units,
  acme.sh's cron and `doorman-quota-reset.timer`. Every file outside the
  repo ships under `deploy/` and is placed by
  `scripts/install-system-files.sh`, which installs the TLS site only once
  the certificate exists and so runs twice at setup.
- **The machine file.** `.env` holds `WORKER_IP`, written by
  `npm run setup -- --worker-ip <ip>` (`scripts/setup.js`: an IPv4 address
  in a private range, exclusive create, refuses to run twice, prints the
  next commands). Everything else is in `network/testnet.env`.
- **Two listeners, one pipeline.** The keyholder table is the ten POST
  routes by level plus nothing; `OPTIONS` on a table path is forwarded
  with no checks; port 80 serves only the ACME path; anything not in a
  table is 404 from the door; a worker that does not answer is 502
  `worker unavailable`, one over 600 s 504 `worker timeout`.
- **Deploy order.** The doorman first (the worker has no internet until
  the NAT exists), then the worker per the operator guide, then the
  registry row gets `https://<doorman static ip>:3000`. The full install is
  the README's "The doorman VM"; the operator guide's step 3 points at it.

### 1.2 Files and variables

The repo: `package.json` (name `doormansoftware`, version `0.1.0`, ES
modules, Node `>=24`, `express` and `canonicalize`), `package-lock.json`,
`.gitignore`, `.editorconfig` (anossoftware's), `.example.env`, `README.md`,
`docs/schemas.md`.

`src/`: `server.js`; `config/env.js`; `crypto/bytes.js`, `hash.js`,
`canonical.js`, `signatures.js` (verbatim copies of anossoftware's, each
with one line saying so); `util/is-object.js`, `result.js`, `version.js`
(copies); `registry/registry.js`; `limit/rate-limit.js`; `door/door.js`,
`forward.js`, `health.js`, `refused.js`, `not-found.js` (copy),
`error-handler.js` (copy, the 413 mapping added); `doors/validator.routes.js`,
`keyholder.routes.js`; `checks/signed-request.js`, `account-keys.js`
(copy), `account-signatures.js`, `create-account.js`, `transfers.js`,
`follow-ups.js`, `reads.js`, `validator-messages.js`, `keyholder.js`.

`scripts/setup.js`, `scripts/install-system-files.sh`;
`network/testnet.env`, `network/testnet.registry.json`;
`deploy/doorman.service`, `doorman-quota-reset.service`,
`doorman-quota-reset.timer`, `nginx/doorman-acme.conf`, `nginx/doorman.conf`,
`nftables.conf`, `sysctl-doorman.conf`, `fail2ban/doorman.conf`,
`fail2ban/doorman-429.conf`.

Variables, read once by `env.js`: shared, in `network/testnet.env`,
`WORKER_VALIDATOR_PORT=3000`, `WORKER_KEYHOLDER_PORT=3200`,
`DOOR_VALIDATOR_PORT=8000`, `DOOR_KEYHOLDER_PORT=8200`, `RATE_PER_SECOND=5`,
`RATE_BURST=20`, `WORKER_TIMEOUT_SECONDS=600`, `HEALTH_TIMEOUT_SECONDS=5`,
`TLS_FULLCHAIN_FILE=/etc/doorman/tls/fullchain.pem`,
`ALLOWLIST_IPS="<fill in>"`; machine, in `.env`, `WORKER_IP`. `required()`
refuses the literal `<fill in>` with `X is still "<fill in>": fill it in
network/testnet.env or .env`; `requiredIPv4` and the IPv4 check on every
`ALLOWLIST_IPS` item are this repo's additions; the integers are
`optionalInteger` with the values above as defaults. No registry path
variable.

Outside the repo, on the VM: `/etc/sysctl.d/90-doorman.conf`,
`/etc/nftables.conf`, `/var/www/acme/`, `/etc/doorman/tls/{key,fullchain}.pem`,
`/etc/nginx/sites-available/{doorman-acme,doorman}` and their links,
`/var/log/nginx/doorman-access.log`, `/etc/fail2ban/jail.d/doorman.conf`,
`/etc/fail2ban/filter.d/doorman-429.conf`, the three units in
`/etc/systemd/system/`, acme.sh under `/root/.acme.sh` with its cron.

The one change in anossoftware: the operator guide (then
`docs/operator-guide.md`, since moved to `guides/operator-guide.md` beside
the repos), step 3, the
Network section (the static IP, IP forwarding, the tags, the four firewall
rules, the worker route, IAP SSH, the budget), with the text the plan gave.

### 1.3 Notes from the build

Where the plan was silent, or named something the code could not take
literally, the simplest thing was chosen and is recorded here; nothing in
1.1 was changed.

- **`createDoor({ routes, workerPort, allowlist })`**, not
  `{ name, routes, workerPort, listenPort }`: the door name and the listen
  port appear only in `server.js`'s boot lines, which `server.js` prints
  from its own table of the two doors, and the allowlist has to come from
  `server.js`, which builds it once (the registry's doorman IPs plus
  `ALLOWLIST_IPS`, one `Set`); each door builds its own limiter from it.
- **`src/door/refused.js`** holds `clientIp(req)` (the `X-Real-IP` header,
  else the socket address) and `logRefused(req, status, reason)`, so
  `door.js`, `forward.js` and `error-handler.js` share one definition of
  the caller and one log line; nothing is set on `req`. The path in the
  line is `req.originalUrl`, as in the 404 body.
- **A check's refusal is `refuse(status, reason)`** from the copied
  `util/result.js`, so it is `{ ok: false, status, reason }`; the door
  reads `status` and `reason`. `ok` and `answer` are unused.
- **`canonicalBytes(payload)`** in `checks/signed-request.js` is the
  worker's `messageOf`, exported: the canonical bytes or null. A payload
  with no canonical form (a lone surrogate) is `400 bad request shape` at
  the door, for create-account as the plan says and for validator
  messages too, where the worker would answer 500.
- **The registry failure is printed by `registry.js` itself**: the file is
  checked at import, so the module catches its own failure, prints
  `Registry failed: <message>` and exits 1. A bad env variable surfaces as
  Node's uncaught error at import, as in the other two servers. The IPv4
  host message goes through the same `fail()` as the copied checks, so it
  is prefixed with the file name like them.
- **`ACCOUNT_TYPES`** (`spending`, `guarded`, `vault`, `assisted`) is a
  constant inside `checks/create-account.js` rather than a copy of
  `account-types.js`: the shape function is its only user.
- **The follow-up kinds are `{ type, signerField }`** constants in
  `checks/follow-ups.js`. The door runs the common shape of
  `checkAttachmentShape` as the plan lists it; a kind's own fields
  (`attestation`'s `accountId`, a vote's `vote`, a verdict's `verdict`) are
  the worker's.
- **`checks/reads.js` and `checks/keyholder.js`** are two files, as the
  plan lists them, though the signed read is the envelope check with
  `accountId` and both signatures; the eight lines are duplicated rather
  than one module importing the other's.
- **`requiredInteger`** is copied into `env.js` with the other helpers and
  has no user today: every integer has a default.
- **`.env` is written 0644 under `wx`** and not chmod-ed afterwards:
  nothing but the door's own user reads it, unlike the validator's, which
  postgres reads.
- **The fail2ban filter regex** is `^<HOST> - \S+ \[[^\]]*\] "[^"]*" 429\s`,
  not the plan's `\[[^\]]+\] ... 429 `: fail2ban cuts the detected date out
  of a line before matching, which leaves `[]` where the timestamp was, so
  the bracket group has to accept zero characters (fail2ban's own
  `nginx-botsearch` writes `\[\]`); and a trailing space does not survive
  the config parser, so the boundary after `429` is written as `\s`.
- **The install script creates `/var/log/nginx/doorman-access.log`**
  (root:adm, 0640, Debian's own mode for nginx logs) when it is missing,
  before fail2ban: on the first pass only the port-80 site is installed,
  and the access log is declared by the TLS site, so without this the jail
  would find no log file. The script also resolves the repo root from its
  own path, so it works from any working directory, and prints the next
  step when the TLS site was skipped.
- **The `worker <port> <message>` line** appends the cause when fetch
  gives one (`fetch failed: connect ECONNREFUSED 10.128.0.2:3000`), since
  fetch's own message says only that it failed.
- **`express.raw` keeps its default `inflate`**: a gzip or deflate body is
  inflated before the cap applies and forwarded inflated, without a
  `content-encoding` header; the wallet never compresses.
- **`HEAD /health`** is answered through Express's own routing of HEAD to
  the GET handler, body stripped; `HEAD` on a table path is 404, like
  `GET`. A method the table does not have on a known path is 404, not 405.
- **The certificate's expiry** is `X509Certificate.validToDate` of the
  first PEM block of the chain file; `daysLeft` is rounded to one decimal.
- **The route tables carry `method`** (always `POST` today) and the door
  registers each route by it, plus `OPTIONS` on the same path.
- **A route with no check** (`/get-keyholder-public-key`) forwards whatever
  body arrived under the cap, with its content type, JSON or not; the
  worker ignores it.
- **The listeners are bound to `127.0.0.1` explicitly** (`LOOPBACK` in
  `server.js`), and the boot lines print that address.
- **The health's `worker` field** is the worker's JSON whatever its HTTP
  status; the `ok` rule compares the status the worker answered with,
  so a worker answering 503 `degraded` with a body makes the doorman
  `degraded` with that body embedded.

## 2. Bootstrap build 1 (2026-10-29)

Built 2026-10-29 straight from
`~/Desktop/Z-TestNet/forclaude/bootstrap-build-1-code-ready.md` (FINAL,
decided in its planning chat): one script per machine for onboarding a
validator, replacing the paste-by-paste walkthrough of the operator guide
with one pasted line per machine. This repo holds two of the three
scripts; anossoftware holds the worker's (its `docs/schemas.md`, section
15). The operator guide, `guides/operator-guide.md` beside the repos, was
rewritten in two parts: Part A, the visit as it runs with the scripts,
and Part B, the same work by hand, the fallback. Nothing about the
servers, the protocol, the registry, the units, the env files or the
existing scripts changed. No check ran but `sh -n` on each script:
validator 5's onboarding visit is the first run and the test.

### 2.1 The decisions, as they apply to the scripts

- **One re-runnable script per machine.** `scripts/bootstrap-project.sh`
  in Cloud Shell does the guide's steps 2 and 5 (the network and Cloud
  KMS); `scripts/bootstrap-doorman.sh` on the doorman VM does step 3,
  then 9.2 (also 11.2) on every later run; anossoftware's
  `scripts/bootstrap-worker.sh` does steps 4, 6, 7, 8, then 9 and 10,
  then 11. Each does what is still missing and answers `already` for
  what is done; the same pasted line runs the script every time, so a
  re-run always runs the latest script and nothing is cloned into the
  login user's home. The keyholder GUI moved to the front of the visit,
  so its three values exist before any VM command.
- **How a script reaches a machine.** One pasted line that downloads it
  from the public repo with `curl -fsSLO` and runs it with `sh` (`sudo sh`
  on a VM), the same line on every run. No dollar sign in any pasted
  line; the scripts themselves use shell variables freely.
- **Arguments.** Named flags, `--name value`, parsed by a `while` over the
  arguments with a `case`; a flag with no value, an unknown flag or a flag
  given twice fails the argument check, and every value is checked for
  shape before anything else happens. `bootstrap-project.sh --zone
  --doorman-ip --id`, all three required on every run (no machine file).
  `bootstrap-doorman.sh --worker-ip --doorman-ip --email`: each required
  until its value is on the machine (`.env`'s `WORKER_IP`, a non-empty
  `/etc/doorman/tls/fullchain.pem`, `/root/.acme.sh/acme.sh`), and a
  value that is given must match what is on disk or what the metadata
  server says, else the argument check fails naming both. So every later
  run is the line with nothing after the script name.
- **What the scripts work out themselves.** Cloud Shell: the project id
  from gcloud's config (the pasted line starts with `gcloud config set
  project`; no project set is an argument failure). The VMs: their own
  name, the external IP, the project id and the zone from the metadata
  server; the region from the zone; a VM script refuses to run on the
  wrong VM. The Cloud Shell script cross-checks the doorman IP against
  the doorman VM's external IP and requires the worker to have none; the
  worker's service account comes from its describe. The KMS key is always
  in the VM's own region: Cloud HSM is available in every regional
  location.
- **Logs and the screen.** `exec 3>&1` keeps the screen; everything else
  goes to the log (`./bootstrap-project.log` in Cloud Shell's working
  directory, `/var/log/doorman-bootstrap.log` on the doorman, mode 0600),
  each run under a header `=== <script> <UTC time> <arguments> ===`. The
  screen gets one line per guide point, `<number> <name>: <result>`, with
  `already` when nothing had to be done, and a final line: `done ...` or
  `failed at step <number> (<name>): see <log>`, the last five log lines
  before it. An argument failure is `failed at the argument check:
  <reason>`. The look points (2.2, 2.9, 3.1) print a line only where
  they yield a value.
- **No prompt anywhere.** `--quiet` on every gcloud command that changes
  something, `DEBIAN_FRONTEND=noninteractive` for apt, `ssh-keygen -N ''`
  for Cloud Shell's key, the firewall delete without its Y/n question.
- **Service users.** Commands the guide runs as `doorman` run the same
  way, through `sudo -iu doorman bash -c '...'`; every git command in the
  repo runs as `doorman`, since git as root in a directory owned by
  another user refuses with "dubious ownership".
- **Nothing private.** The doorman script reads `WORKER_IP` from `.env`
  and `ACCOUNT_EMAIL` from acme.sh's `account.conf`, each with `sed -n` on
  the one line, never by printing a file; it never reads the TLS key,
  and acme.sh prints only the certificate, which is public.
- **The guide.** One file, two parts. Part A: the visit, A1 to A7, the
  three pasted lines and the two SSH lines with placeholders. Part B: the
  eleven steps with their step and point numbers unchanged, so a script's
  `failed at step 3.5` points at B's 3.5; each step's pastes merged into
  one, or two where they depend on a look; the prose cut to the skip
  condition and the success text; the keyholder GUI in step 1; step 5's
  key in the VM's region alone.
- **READMEs, the least.** This README's "The doorman VM" opens with the
  doorman line; its step 5 no longer describes validator 1's unfilled
  row (the door boots whether or not the new operator's row is in, since
  every committed row is filled); "Updating" starts with the short line;
  "Layout" lists the two scripts. The "Next" lines of `setup.js` stay.

### 2.2 Files

New: `scripts/bootstrap-project.sh`, `scripts/bootstrap-doorman.sh`.
Changed: `README.md` (the three edits above), this file. Outside the
repo: `guides/operator-guide.md` rewritten; anossoftware's worker script,
README and design record; keyholdersoftware's README, one sentence.

`bootstrap-project.sh`: Cloud Shell, as the operator, `sh`, log
`./bootstrap-project.log`. Flags `--zone` (`us-east1-b`-shaped; the region
is the zone without its last `-x`), `--doorman-ip` (a public dotted quad),
`--id` (a positive integer). Argument check: a project set, both VMs
describable in the zone, the doorman's `natIP` equal to `--doorman-ip`,
the worker's empty. Step lines, in order: `2.1 project`, `2.2 look`
(worker internal IP, service account), `2.3 static IP`, `2.4 IP
forwarding on doorman`, `2.5 tags`, `2.6 firewall` (the four creates
where missing, then every other rule of the default network deleted in
one `--quiet` delete, named), `2.7 route worker-egress`, `2.8 scope
cloud-platform on worker` (stop, set, start, the internal IP read again),
`2.9 look again` (everything read back; a difference fails naming it),
`2.10 ssh key`, `2.11 budget` (a Console page), `5.2 KMS API`, `5.2 key
ring anos-testnet in <region>` (up to six tries, five seconds apart, after
the API was just enabled), `5.2 key keyholder-<N>` (must be
`ENCRYPT_DECRYPT HSM`), `5.2 binding` (on every run; idempotent), `5.3 KMS
key`. Then `Values for the next lines` (worker internal IP, service
account, KMS key), the doorman's SSH line and the doorman line with the
values filled in, and `done: project <id> is ready for the doorman (step
3) and the worker (step 4)`.

`bootstrap-doorman.sh`: the doorman VM, root, log
`/var/log/doorman-bootstrap.log`. Flags `--worker-ip` (a private dotted
quad, `setup.js`'s rule), `--doorman-ip` (equal to the VM's external IP),
`--email` (one `@`, a dot after it). Step lines: `3.1 look` (Debian 13
required, unattended-upgrades reported), `3.2 packages` (node 24, nginx,
fail2ban, nftables, git; NodeSource's setup script for node), `3.3 user
and repo` (user, clone, `npm ci`, `.env` through `npm run setup`), `3.4
system files, first pass` (the install script when any of its products is
missing), `3.5 certificate` (acme.sh 3.1.6 cloned and installed when
missing, Let's Encrypt as default CA, `--issue` for the IP on the
shortlived profile with exit code 2 counting as issued, `--install-cert`
with the guide's reload command; `already, valid to <date>` when the
chain exists), `3.6 system files, second pass and the door` (the install
script when the TLS site is missing; the door's `Registry` boot line from
its journal, a `Registry failed` line failing the step; both health
answers through nginx as `<port>: <code> <status> (worker <null|present>)`,
503 with the worker null being the expected answer until the worker
runs), `3.7 certificate as the world sees it` (curl to the local port with
`--connect-to`, the chain checked against the IP in the URL), `9.2 pull
and restart` (only when the repo existed before the run: `git pull
--ff-only`, `npm ci` when `package-lock.json` changed, the install script
when `deploy/` or itself changed, else a restart; nothing when HEAD did
not move). Done lines: `done: doorman for worker <ip> is up; the door
answers 503 degraded until the worker runs (step 10)` on a run that did
step 3 work; `done: doorman on registry <16 hex>, <n> active` when the
pull moved HEAD; `done: nothing to do; registry <16 hex>, <n> active,
certificate <d> days left` otherwise.

### 2.3 Notes from the build

Where the plan was silent, the simplest thing was chosen and is recorded
here; nothing in 2.1 was changed.

- **One gcloud describe per field** (`vm_value VM FIELD`) rather than one
  multi-field `value()` format: with tab-separated output an empty middle
  field (the worker's `natIP`) collapses under the shell's field
  splitting, so a single call per field is the unambiguous form. About
  fifteen more gcloud calls, a second or two each.
- **`--quiet` on every gcloud command that changes something**, not only
  the ones known to ask; it is harmless on the rest.
- **The look of 2.2** is written to the log as the guide's tables (the
  addresses, the firewall rules of the default network, the routes to
  `0.0.0.0/0`) plus the values the script keeps, labeled; 2.2 also fails
  when the worker has no internal IP or no service account, since the
  binding of 5.2 would fail later with a worse message.
- **2.9 compares the route as one string**, `0.0.0.0/0 doorman 900
  worker`, the guide's own success line, and the default network's rule
  names, sorted, against exactly the four. The firewall filter is
  `network ~ /networks/default$` for the look, the delete and the check.
- **2.10 creates `~/.ssh` (mode 700)** before `ssh-keygen`, which refuses
  a missing directory; the key is `rsa`, 3072 bits, what gcloud makes.
- **5.2's key ring loop** tries a describe and then a create on each of up
  to six passes, five seconds apart, since right after the API is enabled
  a describe fails for the same few seconds as a create; a key describe
  that fails is read as "missing" and the create's own error is the
  failure if it was something else. **5.3** checks that the assembled
  name is a line of `kms keys list` (`grep -Fx`), which is how the worker
  script assembles `KMS_KEY_NAME` from the metadata server.
- **The Cloud Shell log is 0600 too**, created in the working directory
  before the screen is redirected, and the script does no root check (it
  runs as whoever Cloud Shell is, root in safe mode).
- **The doorman script exports `HOME=/root`** so acme.sh installs under
  `/root` whether or not `sudo` set `HOME`, and `DEBIAN_FRONTEND`.
- **NodeSource's setup script is downloaded to a temporary file and then
  run** instead of piped into bash: a pipe hides a failed download (bash
  exits 0 on empty input and `apt-get install nodejs` would then install
  Debian's node), and `node -v` is checked for `v24` afterwards. The
  temporary directory is removed by the EXIT trap.
- **"Installed" for the apt packages is `dpkg-query -W -f='${Status}'`**;
  node is `node -v` starting `v24`; nginx's version is read from
  `/usr/sbin/nginx -v`.
- **Journal reads are scoped to the door's current systemd invocation**
  (`journalctl _SYSTEMD_INVOCATION_ID=<id>`), so a `Registry` line of an
  earlier boot is never read as this one's; after a restart the script
  waits up to ten seconds for the new line. A door up for weeks may have
  its boot line rotated out of the journal: then the step line says
  `boot line no longer in the journal` and the registry hash and count
  come from the health answer, parsed by node from the JSON, which is
  also where the done lines take them.
- **`git rev-parse` and `git diff` run as `sudo -u doorman git -C
  <repo>`**, without the login shell, so their output is captured clean;
  the clone, `npm ci`, `npm run setup` and the pull keep the guide's
  `sudo -iu doorman bash -c '...'`.
- **3.6 restarts a door that is not active** even when nothing was
  installed in this run (a door someone stopped), so the "nothing is
  restarted" rule of 9.2 concerns only whether HEAD moved.
- **3.5 skips the acme.sh clone when `/root/acme.sh-src/acme.sh` exists**
  (a run that stopped between the clone and the install) and compares
  `--email` with `ACCOUNT_EMAIL` only when `account.conf` has the line.
- **The health line is `<port>: <code> <status> (worker <null|present>)`**
  for both ports; the `Registry` boot line is quoted from the journal as
  it is. A health answer that is nginx's 502 or no answer is retried for
  up to ten seconds before it fails the step.
- **Which done line:** the first-run line when any point of step 3 did
  work in this run, the registry line when the pull moved HEAD, else
  nothing to do.
- **The argument check reads the metadata server before the machine
  files**; a VM that cannot reach it fails the argument check, as does a
  doorman VM with no external IP.
- **The guide's step 2:** the 2.2 look's `echo "project: $(gcloud config
  get-value project)"` became a plain `gcloud config get-value project`
  line, since no pasted line may contain a dollar sign; the delete of 2.6
  carries `--quiet`, since a multi-line paste cannot answer the Y/n
  question (the next pasted line would be read as the answer). Part A
  shows the re-run lines in full, with nothing after the script name, so
  they can be pasted as they stand.
- **`/etc/nftables.conf` is in 3.4's product list** as the plan says,
  though Debian's nftables package ships one; the other four products
  decide the first pass on a fresh VM, and all five exist on an installed
  one.

## 3. Catch-up, ignore votes and joining (2026-11-07)

The doorman's part of anossoftware's catch-up build, from
`~/Desktop/Z-TestNet/forclaude/validator-catch-up-plan-1.md` (FINAL,
2026-11-07; the validator's `docs/schemas.md` section 19): route entries
in `src/doors/validator.routes.js` for the seven new validator-to-validator
messages, so they pass the door. Step 1, built 2026-11-07: `/chain-links`.
Step 2, built the same day: the six others. Nothing else in the door
changes. The relay
(`src/door/forward.js`) passes a worker's answer whole, so a chunk of a
hundred account creations, about six megabytes, passes as it is; health
needs nothing, since the worker's new fields (`chain`, `leader`, `ignored`,
`counted`) ride inside `worker`; the registry file is not changed by the
build. No check ran but `node --check` on the two files: the rig on the
Mac has no doorman, and the relaunch is the test.

### 3.1 The entries

| Path | Cap | Sender field | Step |
| --- | --- | --- | --- |
| `/chain-links` | 4 KB | `validator` | 1 |
| `/ignore-vote` | 4 KB | `startedBy` | 2 |
| `/proof-of-ignore-vote` | 64 KB | `startedBy` | 2 |
| `/no-answer-report` | 4 KB | `reporter` | 2 |
| `/join-request` | 4 KB | `validator` | 2 |
| `/held-rows` | 4 KB | `validator` | 2 |
| `/ready` | 4 KB | `validator` | 2 |

Each entry runs the worker's shape function for its message, copied into
`src/checks/validator-messages.js` with its reasons, then `fromValidator`
with the sender field: the sender an active row of the registry copy, its
signature verifying over the canonical payload. Whether the sender is
counted, the leader or the next in the ring is the worker's, as it is for
the leader calls; a proof's receipts decode as `proofOfAcceptanceCheck`
does.

### 3.2 Notes from the build

Step 1:

- **The copied shape of the chunk read checks `limit` as a positive
  integer only.** Its upper bound, `CHAIN_CHUNK_LINKS`, is a validator
  variable the door does not have; the worker checks it right after the
  shape, so the shape function could be copied as it is.
- **An ignored validator's chunk read passes the door** as it passes the
  worker: `fromValidator` requires an active row, which is membership, and
  a joiner is ignored while it catches up.
- **The README's route table** gained the row; the layout line of
  `validator-messages.js` now counts the catch-up build's routes.

Step 2:

- **The shapes are the worker's six, copied with their reasons**: the vote
  request and the vote receipt (inside a proof) from `src/votes/
  votes.messages.js`, the proof and the report from the same file, the
  three join messages from `src/validators/join.service.js`, with the
  worker's small helpers (`checkIdList`, the join envelope, the tail
  fields) copied beside them. The worker's lists are constants here
  (`ACTIONS`, `VOTES`, `HELD_ROW_TABLES`), as `ACCOUNT_TYPES` is in
  `create-account.js`.
- **The proof's receipts decode as `proofOfAcceptanceCheck` does**: the
  vote receipt's shape, then `signature.key` as a P-256 signature; nothing
  is verified, and `vote` yes or no is not read.
- **What stays the worker's**: whether the starter may start the vote (the
  leader, or the next in the ring), the floor, the vote itself, the leader
  of a join, the hold, the tails, the cap on `limit` of a held rows
  request, and the 503 `not counted yet` a joiner answers to every other
  POST, which the door relays as any other answer.
- **The caps** follow the plan's table: 64 KB for the proof (a vote with
  24 receipts measures about 12 KB), 4 KB for the rest. The six are under
  1 KB each; a held rows page of a hundred rows with their attachments is
  an answer, which the relay passes whole.

## 4. The assisted signing rule (2026-11-07)

The doorman's part of anossoftware's assisted signing change, from
`~/Desktop/Z-TestNet/forclaude/assisted-signing-plan-1.md` (FINAL,
2026-11-07; the validator's `docs/schemas.md` section 20): an assisted
transfer signs like every other transfer, **any two pairs**, in place of
the rule of its own, pair one and the wallet pair, under which nothing
left an assisted account without the wallet's signature. The door refuses
at the door what the worker would refuse, under the same rule, so the
`assistedAnosTransfer` row of `TRANSFER_RULES` (`src/checks/transfers.js`)
says `ANY_TWO_PAIRS`, and the old rule is deleted from the door's copy of
the signature check (`src/checks/account-signatures.js`) as it is from the
worker's; without the change the door would bounce an assisted transfer
signed by the two user pairs before a validator saw it. Built 2026-11-07.
Nothing else in the door changes: the follow-up routes, the fund routes,
the validator routes and the relay are as they were, and no file under
`deploy/` or `fail2ban/` changes. No check ran but `node --check` on the
two files; the relaunch is the test, and what the wallet sends today, pair
one and the wallet pair, passes both rules.

### 4.1 The change

- `src/checks/transfers.js`: the `ASSISTED_ANOS_TRANSFER` row of
  `TRANSFER_RULES` is `ANY_TWO_PAIRS`; the import drops
  `PAIR_ONE_AND_WALLET`; the comment above the map says any two pairs for
  every one of the five since 2026-11-07. The map stays: `isTransferType`
  and `anosTransferCheck` read it.
- `src/checks/account-signatures.js`: `PAIR_ONE_AND_WALLET`, its list of
  pairs and its branch in `checkSignaturesDecode` are deleted, with the
  same comment changes as the worker's copy; the `rule` parameter,
  `ANY_TWO_PAIRS`, `MIN_SIGNING_PAIRS` and the throw for an unknown rule
  stay. The refusal for too few pairs is the worker's: `signatures must
  come from at least 2 of the key pairs key1, key2 and walletKey`.
- `README.md`: the `/anos-transfer` row of the check table, and the
  design record paragraph names this section.

### 4.2 Notes from the build

- **Main had moved on.** The plan names main at 02358f7; the build was
  made on b6f52cc, the merge of the `updatevalidator18` branch. Every line
  the plan quotes was where it said.
- **Nothing else in the door named the old rule**: a search for
  `PAIR_ONE_AND_WALLET`, `pairOneAndWallet` and "pair one and the wallet"
  found only the two files and the README row the plan lists.
- **The README row** now ends "at least two of the three pairs (any two
  pairs, every type since 2026-11-07)"; the words that named a rule per
  type went with the rule.
- **Checks.** `node --check` passed on both files; no door was started and
  no test script was written.

## 5. The break-glass transfer (2026-11-08)

The doorman's part of anossoftware's break-glass change, from
`~/Desktop/Z-TestNet/forclaude/break-glass-plan-1.md` (FINAL, 2026-11-08;
the validator's `docs/schemas.md` section 22): the signing keys of an
account now die with its passkey, and a new transaction type,
**`breakGlassTransfer`**, signed by the account's break-glass pair alone
and attested by two attestors, moves the whole balance to a new account of
the same type; a new follow-up kind, **`breakGlassCancel`**, signed by the
same pair, takes a move back. The worker's rule, `BREAK_GLASS_PAIR`: the
break-glass pair alone, both keys present and verifying against the
account's `break_glass_pk` and `break_glass_pk_pq`, and no signature from
the three user pairs beside them, refused with `a breakGlassTransfer is
signed by the break-glass pair alone`. The door refuses at the door what
the worker would refuse under that rule, up to the point where a key would
be needed: the sixth type passes the transfer shape and the new rule
(`src/checks/transfers.js`, `src/checks/account-signatures.js`), and the
cancel has its route, `POST /break-glass-cancel`, with its kind under the
same rule (`src/checks/follow-ups.js`, `src/doors/validator.routes.js`);
without the change the door would bounce every move as an unknown
transaction type and every break-glass cancel as a path not in the table,
before a validator saw them. Step 2 of the plan, built 2026-11-08. Nothing
else in the door changes: the account-level reads pass by shape whoever
signed them, so the recovery's read of an old account with the break-glass
pair needs no line; the fund routes, the validator routes, the keyholder
door and the relay are as they were, and no file under `deploy/` or
`fail2ban/` changes. No check ran but `node --check` on the four files
and one import of them (5.2); the relaunch after the testnet reset is the
test, every validator and its doorman on the new code before the wallet,
which is the only thing that sends the new type.

### 5.1 The change

- `src/checks/account-signatures.js`: `BREAK_GLASS_KEYS` (the pair's two
  fields, `breakGlassKey` P-256 and `breakGlassPostQuantumKey` ML-DSA-87)
  and `BREAK_GLASS_PAIR`, the worker's constants copied;
  `checkSignaturesDecode` gains the rule's branch after the walk over the
  three signing pairs: a user-pair signature present is refused with the
  worker's reason, then the break-glass pair goes through the same per-key
  checks as a signing pair, both fields present, each a string, each
  decoding for its algorithm. The per-key checks moved into `checkPair`,
  shared by the walk and the branch, as in the worker's copy. The header
  says two rules.
- `src/checks/transfers.js`: `BREAK_GLASS_TRANSFER`, the sixth row of
  `TRANSFER_RULES`, `[BREAK_GLASS_TRANSFER, BREAK_GLASS_PAIR]`; the shape's
  reason names six types, the worker's string as it is; the comments say
  six.
- `src/checks/follow-ups.js`: the kind `breakGlassCancel` (`type`
  `breakGlassCancel`, signer `accountId`, `rule` `BREAK_GLASS_PAIR`), the
  eighth; `followUpCheck` checks the signatures under the rule of the kind
  `checkAttachmentShape` found, `kind.rule ?? ANY_TWO_PAIRS`, so the other
  seven kinds are untouched. The header says five routes and eight kinds.
- `src/doors/validator.routes.js`: `POST /break-glass-cancel`, 64 KB,
  `followUpCheck([breakGlassCancel])`, after `/assisted-transfer-cancel`;
  the import; the comment on the follow-up routes. No read line.
- `README.md`: the `/anos-transfer` row (six types, two rules), a
  `/break-glass-cancel` row, the Layout lines of `account-signatures.js`
  (two rules) and `follow-ups.js` (five routes, eight kinds), and the
  design record paragraph names this section.
- `docs/schemas.md`: 1.1's body caps count nine wallet submission routes;
  this section.

### 5.2 Notes from the build

Where the plan was silent the simplest thing was chosen and is recorded
here; nothing in 5.1 was changed.

- **The build was made on main at bdd901c**, the merge of the
  `updatevalidator19` branch. Every line the plan quotes was where it
  said. The validator's step 1 was read from its working tree, not yet
  committed there; the strings the door mirrors are its.
- **`BREAK_GLASS_KEYS` keeps the worker's `publicKey` field** (`breakGlassPk`,
  `breakGlassPkPq`), as the door's copy of `SIGNING_PAIRS` does, so the
  constant is the worker's as it stands; the door reads `name` and
  `algorithm` only, as its comment says.
- **`checkPair(signatures, pair)`** is the worker's `checkPair` without the
  account and the message: the presence, string and decoding checks of
  one pair, used by the walk over `SIGNING_PAIRS` and by the break-glass
  branch, so every reason string exists once, as on the worker; the walk
  skips a pair with neither half present, as before.
- **The order of the reasons is the worker's**: the three signing pairs
  are walked first, so under the break-glass rule a user pair with one
  half present is refused as malformed before the rule's own reason, and
  under any two pairs a break-glass signature is ignored, as any unknown
  field is.
- **The reason for a user-pair signature under the break-glass rule names
  the `breakGlassTransfer` even on a `breakGlassCancel`**, the worker's
  string as it is (its 22.4).
- **The follow-up kinds gained an optional `rule`**; the seven existing
  kinds have none and fall to `ANY_TWO_PAIRS` through `??`, so the
  attestation and the sender's any-two-pairs cancel reach a break-glass
  row through the door as they do on the worker, which checks nothing
  about the row's type.
- **Doc spots beyond the plan's list**: none. A search for the counts
  (five transfer types, seven kinds, four follow-up routes, eight wallet
  submission routes) and for "any two pairs" across `src/`, the README
  and this file found only the lines the plan names; the Layout line of
  `account-signatures.js` already said "the two rules", left over from
  before section 4, and is true again.
- **Checks.** `node --check` passed on the four files. Beyond the plan,
  the four modules were imported once from the shell (`node -e`, nothing
  written to the repo), to catch a wrong export name that a syntax check
  cannot: they imported, and the route table had its thirty rows with
  `/break-glass-cancel` at 64 KB. The same shell line ran
  `checkSignaturesDecode`, `anosTransferCheck` and the cancel's check on
  strings of the right lengths and on junk: the break-glass pair alone
  passed under its rule and was refused under any two pairs; a user pair
  beside it or instead of it got the worker's reason; a missing half, a
  non-string and a string that does not decode got the pair's reasons;
  two user pairs with a stray break-glass pair passed under any two
  pairs; and an unknown type's reason named the six types. No door was
  started, no test script or fixture was written.

## 6. The DAO stake read (2026-11-08)

The doorman's part of the DAO voting ledger, from
`~/Desktop/Z-TestNet/forclaude/dao-voting-plan-1.md` (FINAL, 2026-11-08;
the validator's `docs/schemas.md` section 23): plain-text proposals that
collect support like a petition and then take two weeks of votes for and
against, one staked anos one vote, kept on the masterpod (its spec,
section 15). When a proposal is posted, and again when it goes to a vote,
the masterpod takes one snapshot of every account's DAO stake from a
validator through one new read, **`POST /list-dao-stakes`**, public: no
envelope, no signature, no middleware, the first route of the kind, since
everything it answers is already on the public chain, the masterpod has
no anos account and no validator key to sign with, and the doorman's rate
limit covers abuse. The body is `{}`; the worker's one check is that the
body is an object, else `400 bad request shape`, and nothing in it is
read; the answer is `200 { asOf, total, stakes: [ { accountId,
daoVoteStake } ] }`, every `stakes` row with DAO stake, account id
ascending, or `503 not counted yet` from a joiner. The validator door
passes only the paths in its table, so the read gets its line, `POST
/list-dao-stakes` at 4 KB, with a check of its own that refuses at the
door what the worker would refuse, the object check (`src/checks/reads.js`
`publicReadCheck`, `src/doors/validator.routes.js`); without the line the
door would answer 404 to every snapshot before a validator saw it, and the
masterpod would move on to its next URL. Step 2 of the plan, built
2026-11-08. Nothing else in the door changes: the seven signed reads, the
submission, follow-up and validator routes, the keyholder door, the rate
limit and the relay are as they were, and no file under `deploy/` or
`fail2ban/` changes; nginx's cap on the port stays at 256k, the route's
own cap is the 4 KB. No check ran but `node --check` on the two files; the
pull on each doorman is the test (the plan's section 7), every doorman
the masterpod's `VALIDATOR_URLS` names on the new code before the
masterpod, since a doorman without the line answers 404 and the masterpod
moves on.

### 6.1 The change

- `src/checks/reads.js`: `publicReadCheck(body)`, after `signedReadCheck`:
  `isObject(body)` (`src/util/is-object.js`), else `refuse(400, 'bad
  request shape')`, the worker's own check (its `reads.service.js`
  `listDaoStakes`); the import of `isObject`. The header comment names the
  seven signed reads and the one public read, each with its check.
- `src/doors/validator.routes.js`: the import of `publicReadCheck`, and
  after `/list-disputed-escrows`, under the comment "The public read
  (docs/schemas.md section 6)", `{ method: 'POST', path:
  '/list-dao-stakes', maxBytes: 4 * 1024, check: publicReadCheck }`.
- `README.md`: a `/list-dao-stakes` row after the signed-reads row of the
  validator door's table; the Layout line of `checks/reads.js`, the seven
  signed reads and the one public read; and, on the user's word (6.2),
  the design record paragraph names this section.
- `docs/schemas.md`: this section; and, on the user's word (6.2), 1.1's
  body caps bullet counts the seven signed reads and names this route's
  4 KB.

### 6.2 Notes from the build

Where the plan was silent the simplest thing was chosen and is recorded
here; nothing in 6.1 was changed.

- **The build was made on main at 492725a**, the break-glass commit of
  section 5. Every line the plan quotes was where it said. The validator's
  step 1 was read from its commit b8c8d32, "The DAO stake read:
  /list-dao-stakes, public"; the string the door mirrors, `bad request
  shape`, is its `BAD_SHAPE`.
- **The reason is written out**, `'bad request shape'`, as the plan gives
  it. `signed-request.js` exports the same string as `BAD_SHAPE` for the
  checks that spell it beside `parseSignedRequest` (`create-account.js`,
  `validator-messages.js`); either spelling sends the same body.
- **The header comment stays the JSDoc of `signedReadCheck`**, as it was,
  now opening with the two kinds of read and the check of each; the public
  read's function has a short JSDoc of its own below it.
- **The import of `isObject`** sits between the crypto import and the
  result import, the file's imports being in path order, as in
  `transfers.js` and `follow-ups.js`.
- **The route comment ends with a period**, as every comment in the table
  does; the plan quoted it without one. The line sits under a blank line,
  a group of its own after the signed reads, as the table's other groups
  are set apart.
- **The 4 KB cap is the plan's**: a body of `{}` is two bytes, and the
  door's other routes with next to nothing in the body are capped at 4 KB
  too. The header comment of `validator.routes.js`, which lists measured
  sizes, was not touched.
- **The README row** says what the door checks (an object, 400 `bad
  request shape`), that the read is public and since when, and that the
  stakes are the worker's, in the shape of the table's other rows.
- **Two doc spots beyond the plan's list were fixed on the user's word**,
  as the validator's 23.4 had two, after the step was committed: the
  README's design record paragraph, which listed sections 1 to 5 of this
  file, now names this one; and 1.1's body caps bullet above, which had
  said "16 KB for the five signed reads" since build 1 while the table had
  seven, now counts seven and names this route's 4 KB. The bullet still
  does not name the catch-up build's 4 KB routes, which are older than
  this step and were left alone. Nothing else the change made false was
  found: a search for "five signed reads", "seven signed reads", "public"
  and "unsigned" across `src/`, the README and this file found only the
  Layout line the plan names and the bullet.
- **Checks.** `node --check` passed on the two files. No door was started,
  nothing was imported from the shell and no test script was written.

## 7. The fund proposal reads (2026-11-08)

The doorman's part of the Guardians plan, from
`~/Desktop/Z-TestNet/forclaude/wallet-guardians-plan-1.md` (FINAL,
2026-11-08; the validator's `docs/schemas.md` section 25, which the plan
first called 24, that number having been taken by the appointed stakes):
the wallet gets a Guardians page under its DAO page, `/dao/guardians`,
where everyone signed in sees the fund's proposals, their payouts, the
votes and the decided list, and an account with at least one guardian
vote proposes and votes. The validators keep the guts they had (the
`fundProposal` transaction, the `guardianVote` follow-up, the tally in the
leader round, the archives a decided proposal becomes) and gain the
reading side: two public reads built like `/list-dao-stakes` (section 6),
no envelope, no signature, no middleware, since everything they answer is
the fund's business, a written proposal's payouts being on the public
chain and the votes the guardians' public act on the fund's money.
**`POST /list-fund-proposals`**, body `{ status: 'open' | 'decided',
limit?, offset?, from?, to? }`, answers `200 { settings, proposals }`:
with `open` the one row the fund can hold at a time, with `decided` the
archived proposals newest first, 20 at a time, after `offset` rows and
within `from` and `to` when given. **`POST /get-fund-proposal`**, body
`{ transactionId: hex }`, answers `200 { settings, proposal }`, the item
plus its payouts and the proposer's weight, else `404 unknown proposal`.
`settings` carries the validator's four guardian numbers, so the wallet
reads the rule from the validator. The worker's first check on both is
that the body is an object, else `400 bad request shape`; the fields are
its own too (`400 invalid status`, `invalid limit`, `invalid offset`,
`invalid from`, `invalid to`, `invalid transactionId`), and a joiner
answers `503 not counted yet` as to every POST. The validator door passes
only the paths in its table, so each read gets its line, `POST
/list-fund-proposals` and `POST /get-fund-proposal` at 4 KB, with the
object check of section 6 at the door (`src/checks/reads.js`
`publicReadCheck`, `src/doors/validator.routes.js`) and the fields left
to the worker; without the lines the door would answer 404 and the wallet
would show the refusal in red on the Guardians page and never a proposal.
Step 2 of the plan, built 2026-11-08. Nothing else in the door changes:
the seven signed reads, the DAO stake read, the submission, follow-up and
validator routes, the keyholder door, the rate limit and the relay are as
they were; no new npm package, no env variable, and no file under
`deploy/` or `fail2ban/` changes; nginx's cap on the port stays at 256k,
each route's own cap is the 4 KB. No check ran but `node --check` on the
two files; the pull on each doorman is the test (the plan's section 6),
the wallet's `defaultValidator` and its doorman first and the wallet
after them, since a wallet against a doorman without the lines shows the
read's refusal and everything else works.

### 7.1 The change

- `src/doors/validator.routes.js`: after `/list-dao-stakes`, under the
  comment "The public read (docs/schemas.md section 6)", `{ method:
  'POST', path: '/list-fund-proposals', maxBytes: 4 * 1024, check:
  publicReadCheck }` and the same line for `/get-fund-proposal`, in that
  order. No new import: `publicReadCheck` came in with section 6. On the
  user's word (7.2), the comment now reads "The public reads
  (docs/schemas.md sections 6 and 7)".
- `src/checks/reads.js`, on the user's word (7.2), comments only: the
  header counts the three public reads and names the two new paths, and
  the JSDoc of `publicReadCheck` names the worker's three functions and
  says whose the fields are. No line of code changes.
- `README.md`: two rows after the `/list-dao-stakes` row of the validator
  door's table; the Layout line of `checks/reads.js`, the seven signed
  reads and the three public reads; and, on the user's word (7.2), the
  `/list-dao-stakes` row says the first public read and the design record
  paragraph names this section.
- `docs/schemas.md`: this section; and, on the user's word (7.2), 1.1's
  body caps bullet names the three public reads at 4 KB.

### 7.2 Notes from the build

Where the plan was silent the simplest thing was chosen and is recorded
here; nothing in 7.1 was changed.

- **The build was made on main at 5f84895**, the commit that named the DAO
  stake read in the design record and the body caps (6.2), on top of
  637ccd6, the stake read's line. Every line the plan quotes was where it
  said. The validator's step 1 was read from its commit aaacc2b, "The fund
  proposal reads: /list-fund-proposals and /get-fund-proposal, public;
  /get-account answers the stakes"; the string the door mirrors, `bad
  request shape`, is its `BAD_SHAPE`, the first check of both
  `listFundProposals` and `getFundProposal` in its `reads.service.js`.
- **`publicReadCheck` is used as it is**, with no check of its own per
  route. The body being an object is what the worker refuses first on
  both reads, and the fields are the worker's by the plan, as `path`,
  `timestamp` and the nonce of a signed read are: the door would have to
  copy the status words, the limit's cap and the hex rule to refuse them,
  and the plan did not ask for the copy.
- **The 4 KB cap is the plan's.** The largest body either read takes is
  small: a decided list with every field filled (`status`, `limit` 200,
  `offset`, `from` and `to` as full ISO 8601 stamps) is 109 bytes, and
  `{ transactionId }` with its 64 hex characters is 84. The header comment
  of `validator.routes.js`, which lists measured sizes, was not touched,
  as in section 6.
- **The two README rows** say what the door checks (an object, 400 `bad
  request shape`), that the read is public and since when, and which
  fields are the worker's with the worker's word for a bad one, in the
  shape of the `/list-dao-stakes` row; the second row says "as above"
  for what the first spells out.
- **Five doc spots beyond the plan's list were fixed on the user's word**,
  as section 6 had two, this time in the build chat before the step was
  committed, comments and prose only, no line of code: the route comment
  the two lines sit under, "The public read (docs/schemas.md section 6)",
  over three lines and naming one section, now "The public reads
  (docs/schemas.md sections 6 and 7)"; the header of `src/checks/reads.js`,
  "the one public read, /list-dao-stakes", now the three with the two new
  paths, and the JSDoc of `publicReadCheck`, which named `listDaoStakes`
  alone and said nothing in the body is read on the worker (true of the
  stake read, not of these two, whose fields the worker reads), now naming
  the three worker functions and whose the fields are; the README's
  `/list-dao-stakes` row, "the one public read", now "the first public
  read"; the README's design record paragraph, which listed sections 1 to
  6 of this file, now naming this one; and 1.1's body caps bullet, which
  named `/list-dao-stakes` alone as the public read at 4 KB, now naming
  the three. Nothing else the change made false was found: a search for
  "signed read", "public read", "unsigned" and "one public" across
  `src/`, the README and this file found only those and the Layout line
  the plan names.
- **Checks.** `node --check` passed on the two files, `validator.routes.js`
  and `reads.js`. No door was started, nothing was imported from the shell
  and no test script was written.

## 8. The owner lookup (2026-11-08)

The doorman's part of the recovery lookup plan, from
`~/Desktop/Z-TestNet/forclaude/recovery-lookup-plan-1.md` (FINAL,
2026-11-08; the keyholder's `docs/schemas.md` section 15): a locked-out
person recovering an anoPod had to type the username of the pod they
lost, and people forget it. The wallet now computes the lookup id from
the nine birth record fields, as it already did, and asks every keyholder
at once which pod deposited for it, through a new unsigned keyholder
route, **`POST /get-owner`**, body `{ lookupId }`, answering `200 {
lookupId, anopodId, keyholderId }`, else `400 bad request shape`, `400
invalid lookupId` or `404 unknown lookup id`; the first `200` wins, and
the masterpod then names the account from the id. The route is level
none, like `/get-keyholder-public-key`: a locked-out person has nothing
to sign with. The keyholder door passes only the paths in its table, so
the route needs one line there before a wallet can reach it; without the
line the door answers `404 Not Found`, which the wallet counts as a
keyholder that did not answer, and with every doorman old the person
reads "The keyholders could not be reached". Step 2 of the plan, built
2026-11-08. Nothing else in the door changes: the nine routes the
keyholder table had, the validator door, the rate limit and the relay are
as they were; no new npm package, no env variable, and no file under
`deploy/` or `fail2ban/` changes; nginx's cap on the port stays at 32k,
the route's own cap the 32 KB of its siblings. No check ran but `node
--check` on the one file; the pull on each doorman is the test (the
plan's section 6): the keyholder and the doorman at each validator's
visit, the masterpod, then the wallet.

### 8.1 The change

- `src/doors/keyholder.routes.js`: after the `/get-keyholder-public-key`
  line, under the comment "Level none: no envelope; the worker checks the
  body's shape itself", `{ method: 'POST', path: '/get-owner', maxBytes:
  32 * 1024, check: null }`. The header comment says ten POST routes. No
  new import.
- `README.md`: the keyholder door table gains a row after
  `/get-keyholder-public-key`, `/get-owner`, none: the worker checks the
  shape; the Layout line of `checks/keyholder.js` says ten keyholder
  routes by level.
- `docs/schemas.md`: this section; 1.1's "Two listeners, one pipeline"
  line says ten POST routes.

### 8.2 Notes from the build

Where the plan was silent the simplest thing was chosen and is recorded
here; nothing in 8.1 was changed.

- **The build was made on main at 81e6684**, the tip after the fund
  proposal reads (section 7). The `/get-keyholder-public-key` line was
  where the plan said; the new line sits under its own comment, as the
  plan quotes it, so the two none-level lines each say why the door has
  no check: the first because the worker does not read the body, the
  second because the worker checks the shape itself (`400 bad request
  shape`, `400 invalid lookupId`, in the keyholder's
  `src/shares/owner.service.js`).
- **`check: null` is the plan's.** The door could refuse a body without a
  `lookupId` string itself, as the validator door's `publicReadCheck`
  refuses a non-object, but the plan gave the shape to the worker and
  asked for no check at the door, so the door caps the size and relays.
- **The 32 KB cap is the siblings'.** The body is `{ lookupId }` with 64
  hex characters, under 100 bytes; the cap matches every other line of
  the table and nginx's 32k on the port. The header comment's measured
  size (a receive-share under 21 KB) was not touched, as in sections 6
  and 7.
- **The README row** says what the door checks (nothing but the cap) and
  points at the keyholder spec with the date, in the shape of the
  `/get-keyholder-public-key` row above it.
- **`node --check`** passed on `src/doors/keyholder.routes.js`. Nothing
  booted; no doorman was touched.

## 9. The locked transfer cancel (2026-11-11)

The doorman's part of the locked transfer cancel, from
`~/Desktop/Z-TestNet/forclaude/locked-transfer-cancel-plan-1.md` (FINAL,
2026-11-11; the validator's `docs/schemas.md` section 28 and 5.8): a
guarded or vault transfer waits out its lock on the validators, a week or
a month in production, and nothing could be done with it meanwhile, so a
transfer sent by mistake went through when the lock ended. The sender can
now take it back until it is written, with a new follow-up kind, the
ninth, **`lockedTransferCancel`**, at a route of its own, **`POST
/locked-transfer-cancel`**: `{ payload: { type: 'lockedTransferCancel',
transactionId, accountId, signedAt }, signatures }`, signed by the
sender, `accountId`, with the account's own keys under the usual rule,
any two pairs. The kind names no rule and has no field of its own. The
validator door passes only the paths in its table, so the route gets its
line, `POST /locked-transfer-cancel` at 64 KB, with the check every
follow-up route has, built from its one kind (`src/checks/follow-ups.js`,
`src/doors/validator.routes.js`): the common shape of a follow-up, then
the signatures decoding under any two pairs. Without the line the door
would answer `404 Not Found` to every cancel before a validator saw it,
and a press of the wallet's button (the plan's step 4) would end in that
refusal. The rest is the worker's, as for every follow-up: the held row,
the sender, the wait before a cancel (the validator's 27.2) and the
cancellation slot. The plan's step 1, the time check on every incoming
transfer (the validator's section 27), changes nothing at the door, which
compares no date with a clock. Step 3 of the plan, built 2026-11-11.
Nothing else in the door changes: the five other follow-up routes and
their eight kinds, the submission routes, the reads, the validator
routes, the keyholder door, the rate limit and the relay are as they
were; no new npm package, no env variable, and no file under `deploy/`
changes; nginx's cap on the port stays at 256k, the route's own cap is
the 64 KB of the other follow-up routes. The checks were `node --check`
on the two files and one import of the route table, and beyond the plan
the new route's check run on made-up bodies (9.2); no door was started.
The last pull at the phase 3 launch is the test, every validator and
every doorman on the new code before a wallet can cancel (the plan's
decision 19 and section 5).

### 9.1 The change

- `src/checks/follow-ups.js`: the kind `lockedTransferCancel` (`type`
  `lockedTransferCancel`, signer `accountId`, no `rule`), the ninth,
  frozen, after `assistedTransferCancel`, with a one-line comment as the
  others have. It names no rule, so `followUpCheck` checks its signatures
  under any two pairs, through `kind.rule ?? ANY_TWO_PAIRS`, as for the
  seven other kinds without one. `followUpCheck` and
  `checkAttachmentShape` are untouched. The header says six follow-up
  routes, names `/locked-transfer-cancel`, and says nine kinds; and, on
  the user's word (9.2), its list of the worker's kind modules names
  `src/locked-transactions/`.
- `src/doors/validator.routes.js`: the import; `{ method: 'POST', path:
  '/locked-transfer-cancel', maxBytes: 64 * 1024, check:
  followUpCheck([lockedTransferCancel]) }` after the line of
  `/assisted-transfer-cancel`; the comment on the follow-up routes says
  six.
- `README.md`: a `/locked-transfer-cancel` row in the validator door's
  table, after the row of `/assisted-transfer-cancel`; the Layout line of
  `checks/follow-ups.js` says six routes and nine kinds; the design record
  paragraph names this section and, on the user's word (9.2), section 8.
- `docs/schemas.md`: this section; 1.1's body caps bullet. The wallet
  submission routes are ten with the new one. The bullet said "64 KB for
  the nine wallet submission routes" and first became "ten", the plan's
  change; on the user's word (9.2) it says "the other nine", since
  `/create-account`, the tenth, has 96 KB.

### 9.2 Notes from the build

Where the plan was silent the simplest thing was chosen and is recorded
here; nothing in 9.1 was changed.

- **The build was made on main at 2b166aa**, the merge of the `seth`
  branch, the commit the plan read, with a clean working tree. Every line
  the plan quotes was where it said, and the last section was 8, so this
  is 9, as the plan expected. The validator's steps 1 and 2 were read from
  its commits 0f80003 and becc435. The strings the door mirrors are its:
  the type `lockedTransferCancel` and the signer field `accountId`
  (`src/locked-transactions/locked-transfer-cancel.js`), and the path
  (`src/locked-transactions/locked-transactions.router.js`). Its
  `checkAttachmentShape` has the reasons of the door's copy, word for
  word, so the copy needed no change, as the plan says.
- **Nothing differed from the plan.** The kind has its two members and no
  `rule`, frozen, after `assistedTransferCancel`. The route line is the
  plan's, after the line of `/assisted-transfer-cancel` and so before the
  line of `/break-glass-cancel`. The README row has the plan's words.
- **Where the plan left the words open.** The kind's comment is "The
  sender taking a guarded or vault transfer back.", in the words of the
  assisted cancel's comment above it; until when the worker accepts a
  cancel is not said at the door. The import of `lockedTransferCancel`
  stands after `guardianVote`, the list being in alphabetical order. In
  the header of `follow-ups.js` the new path stands after
  `/assisted-transfer-cancel`, the table's order, and the header's first
  paragraph was wrapped again from there on; its other words are as they
  were. In the comment on the follow-up routes only "five" became "six".
  The README's design record paragraph gained its clause at the end, in
  the manner of the clauses before it.
- **The cap is the plan's**, the 64 KB of the other follow-up routes. A
  cancel signed by all three pairs, in hex, measures 28,507 bytes; the
  wallet signs with two. The header comment of `validator.routes.js`,
  which lists measured sizes, was not touched: its "a transfer or
  follow-up with three pairs 28 KB" covers the cancel.
- **Three places the plan does not name** were first left as they were
  and then changed on the user's word, given the same day when the build
  was reported: "Yes, fix them". Comments and prose only, no line of
  code. In the header of `src/checks/follow-ups.js`, the list that says
  where the worker's kind modules are had `src/assisted-transfers/`,
  `src/fund/guardian-vote.js` and `src/escrow/`, and has
  `src/locked-transactions/` too, where the new kind's module is; the
  header's second paragraph was wrapped again from there on, its other
  words as they were. The README's design record paragraph named
  sections 1 to 7 and, with this step, 9: section 8, the owner lookup,
  had never been added to it, and is named now, before section 9. And
  1.1's body caps bullet above: it gave 64 KB to "the nine wallet
  submission routes", then to "the ten" with the plan's change, and the
  count included `/create-account`, which the same sentence gives 96 KB,
  as it had since build 1; it says "the other nine" now, the ten less
  `/create-account`, and three of its lines were wrapped again. Nothing
  else that the new route made false was found. A search of the whole
  repo for the counts of routes and kinds and for the names of the two
  older cancels found only the lines the plan names and the dated notes
  of the sections before this one, which tell what was true when they
  were written. Every check below was run once more after these changes,
  with the same answers.
- **Checks.** `node --check` passed on `src/checks/follow-ups.js` and
  `src/doors/validator.routes.js`, on Node 24.22.0. One import of
  `src/doors/validator.routes.js` from the shell, run from a folder
  outside the repo, printed the new route's row: `POST`,
  `/locked-transfer-cancel`, 65536 bytes, a check function, the row
  frozen; row 7 of 34, after `/assisted-transfer-cancel` and before
  `/break-glass-cancel`; the path once in the table. The import needed no
  env value and no key file: the table's imports reach the registry copy,
  read from the committed file, and nothing of `src/config/env.js`.
- **Beyond the plan, the route's check on made-up bodies.** A throwaway
  script outside the repo imported the same table and ran the check of
  the new route on bodies whose signatures were zero bytes of the right
  lengths, which the door only decodes. 21 answers, all as expected. A
  cancel signed by pair one and the wallet pair, as the wallet signs, by
  the two user pairs, or by all three, passed. Refused, each with the
  worker's reason: a body that is not an object; no payload; another
  kind's type, or none (`payload.type must be "lockedTransferCancel"`);
  no `transactionId`, no `accountId`, no `signedAt`; no signatures; one
  pair alone, and the break-glass pair alone (`signatures must come from
  at least 2 of the key pairs key1, key2 and walletKey`); half a pair; a
  signature that is not a string; one that does not decode. The same
  cancel sent to `/assisted-transfer-cancel` or `/break-glass-cancel` was
  refused for its type, and each of those two routes still passed its own
  kind.
- **Beyond the plan, the two tables side by side.** The 34 paths of the
  door's table are the 34 `POST` paths the validator's routers serve at
  becc435, no more and no fewer.
- **No door was started**, no validator and no doorman was touched, and
  no test script or fixture was written into the repo.

## 10. The worker's disk, its backups, the key bucket and the budget (2026-11-12)

Four more things for `scripts/bootstrap-project.sh`, the script a banker's
Cloud Shell line downloads, from
`~/Desktop/Z-TestNet/forclaude/cloud-shell-script-plan-1.md` (FINAL,
2026-11-12) and, for the backups,
`~/Desktop/Z-TestNet/forclaude/worker-backups-plan-1.md` (FINAL,
2026-11-10, not built until now): the worker's disk grown from the
Console's 10 GB to 50 GB; a copy of the worker's whole disk every 4 hours,
kept 14 days, in a Backup and DR vault in the banker's own project; a
locked bucket for the three key files of the keyholder GUI; and a billing
budget. Until this build no worker had a backup, the disk was the default,
the budget was a Console page the script only named, and the GUI's README
told the banker to upload `key3.blob` to a bucket of their own making. The
banker still pastes one line, the A3 line of the operator guide; a banker
set up before this build pastes it once more at the last pull of the phase
3 launch (`~/Desktop/Z-TestNet/test_net_phase_3_launch/`). Nothing under
`src/`, `deploy/` or `network/` changed, and the doorman itself runs none
of this.

### 10.1 The decisions, as they apply to the script

- **The disk, point `2.12`.** The worker's boot disk is read from the VM
  (`disks[0]`) and its size from the disk. Under 50 GB it is grown to 50,
  with `--quiet`, which answers the resize's question with yes, and the
  worker is stopped. Then, whatever happened before, a worker that is not
  `RUNNING` is started, and its internal IP read again for the values at
  the end. So a run that ended between the stop and the start is mended
  by the next one, which finds the disk at 50 GB and the worker off.
  Google's page says a VM made from a public image takes the new space
  without a restart; that had not been seen on Debian 13, and the stop
  and start is what `2.8` already does.
- **The backups, points `12.1` to `12.5`,** as the backups plan's section 2
  has them: the API `backupdr.googleapis.com`; the vault `worker-vault` in
  the worker's region, 14 days enforced, `within-project`, the 14 days
  locked from seven days after the run (`--effective-time`, a date, worked
  out with GNU `date` and, where that fails, with BSD `date`); the plan
  `worker-plan`, one rule `worker-rule`, hourly, every 4 hours, window 0
  to 23 UTC, 14 days; the attachment `worker-association` of the plan to
  the VM `worker`. The vault has the key ring's six tries, five seconds
  apart, around the first call after the API was enabled. `12.5` reads
  the attachment's state, plan and VM, and waits up to two minutes (24
  tries, five seconds apart) for the state `ACTIVE`; only the state ends
  the run. A vault and a VM in one project need no role granted.
- **The bucket, points `13.1` to `13.3`.** `gs://<project id>-key-backup`,
  in the worker's region, uniform bucket-level access, public access
  prevention, a retention period of 365 days. The lock of the retention
  period asks before it locks and its answer under `--quiet` is no, with
  no error; so `13.2` pipes `y` into the command, and `13.3` reads the
  lock back from the bucket's description as JSON (`"isLocked": true`) and
  ends the run, naming the line to paste by hand, when it is not there.
- **The budget, point `14.1`, last, and never ending the run.** The two
  APIs `cloudbilling.googleapis.com` and `billingbudgets.googleapis.com`,
  the project's billing account, its currency, the amount for that
  currency (USD 100, THB 3500, EUR 90, GBP 80, CAD 140, AUD 150, SGD 135,
  JPY 15000), the budgets of the account by display name, then the
  budget `anos validator <project id>`: that amount a month, this project
  only, alerts at 90 and 100 percent. Whatever fails, the point prints
  `14.1 budget: not made here; ...` with the Console page, the reason is
  in the log, and the run goes on to `done`.
- **Point `2.11`** keeps its number and prints one line that points to
  `14.1`.
- **A second run** answers `already` at every one of the new points.

### 10.2 Files

Changed: `scripts/bootstrap-project.sh` (the header comment; `2.11`; the
new `2.12`; the new `12.1` to `14.1` between `5.3` and the values; the
`done` line, which now names steps 12 and 13). `README.md` (the scripts
table: steps 2, 5, 12, 13 and 14; the sentence on the budget). This
section. Beside the repo: `guides/operator-guide.md` (A3; B 2, points 11
and 12; the new steps 12, Backups, with "If the worker is lost", 13, The
bucket for the key files, and 14, The budget).

What each new point prints, the first time and on a later run:

| point | first run | later |
| --- | --- | --- |
| `2.11` | `budget: made at the end of this run, point 14.1` | the same |
| `2.12` | `worker disk: grown from 10 GB to 50 GB; worker stopped and started (internal IP <ip>)` | `worker disk: already 50 GB` |
| `12.1` | `Backup and DR API: enabled` | `already enabled` |
| `12.2` | `vault worker-vault in <region>: created, the 14 days locked from <date>` | `already` |
| `12.3` | `plan worker-plan: created, a backup every 4 hours, kept 14 days` | `already` |
| `12.4` | `association worker-association: created, the first backup within 4 hours` | `already` |
| `12.5` | `look again: ACTIVE worker-plan worker` | the same |
| `13.1` | `bucket <project id>-key-backup: created in <region>, every file kept 365 days` | `already` |
| `13.2` | `bucket lock: locked` | `already locked` |
| `13.3` | `look again: <project id>-key-backup is locked` | the same |
| `14.1` | `budget: made, <amount> <currency> a month, alerts at 90 and 100 percent` | `budget: already` |

### 10.3 Notes from the build

- **The build was made on main at 3ac3521**, the merge of the `seth`
  branch with row 25, with a clean working tree, in the planning chat
  itself, on the user's word that the plan was final. The four edits of
  the plan's section 1 went in word for word: the built file is equal,
  byte for byte, to the scratch copy that passed `sh -n` and `dash -n`
  before the plan was final, and `sh -n` passed again on the built file.
  Nothing ran against Google: the first run is the user's, on validator 1,
  before the first banker of the last pull (the plan's section 5).
- **Nothing differed from the plan.** The last section was 9, so this is
  10, as the plan says.
- **Not seen yet, and to be read at that first run:** the exact words
  Google prints for the vault, the plan and the attachment; whether 4
  hours is taken as the least between two backups of a VM (the command's
  reference says 4 to 23; two how-to pages say six; if 4 is refused the
  number becomes 6, by the backups plan's own words, "the tightest the
  service allows"); whether the attachment's `resource` reads `worker`
  (only its state ends the run, so another reading does no harm); the
  field names of the bucket's description (the lock is found by its JSON
  text, whichever shape the description has); whether `365d` is taken for
  the retention period as Google's examples write it; whether Debian 13
  shows about 50G after the start; and the billing calls, which need the
  banker to hold a role on their billing account.
- **Validators 1 to 4** were set up by hand and never ran this script;
  the same first run shows whether every older point answers `already`
  there.

## 11. The bucket for the keyholder's share copies (2026-11-12)

One more step for `scripts/bootstrap-project.sh`, from section 2 of
`~/Desktop/Z-TestNet/forclaude/keyholder-share-copies-plan-1.md` (FINAL,
2026-11-12): step 15, a second locked bucket in the banker's own project.
The keyholder writes one small file there for every share it saves
(keyholdersoftware `docs/schemas.md` section 16). The vault of step 12
copies the worker every 4 hours, so a worker restored from it lacks the
shares that came after the last copy; their files are in this bucket. The
banker still pastes one line, the A3 line of the operator guide. A banker
set up before this build gets step 15 from the Cloud Shell line of the
last pull (`~/Desktop/Z-TestNet/test_net_phase_3_launch/last-set-up-commands.md`,
step 2), which comes before the worker's paste there. Nothing under
`src/`, `deploy/` or `network/` changed, and the doorman itself runs none
of this. The worker's calls to the bucket leave through the doorman's
NAT, like its other calls, and count toward the egress quota; a file is a
few kilobytes.

### 11.1 The decisions, as they apply to the script

- **Where.** After `14.1` and before the values that leave the script.
  The shape is step 13's. Step 13 is not touched: step 15 has its own
  variable for its bucket (`COPIES_BUCKET`) and its own function for its
  lock (`copies_bucket_locked`).
- **`15.1`, the bucket.** `gs://<project id>-share-copies`, in the
  worker's region, uniform bucket-level access, public access prevention,
  a retention period of 365 days; `already` when a describe finds it. No
  old versions are kept and no filter is set.
- **`15.2`, the lock** of the 365 days, the `y` piped in as at `13.2`;
  `already locked` when the bucket's description says so. Locking puts a
  lien on the project, as step 13's lock does.
- **`15.3`, the worker's permission.** `roles/storage.objectCreator` on
  the bucket for the worker's service account, the one `2.2` read. Set on
  every run, as the KMS binding of `5.2` is. The role lets the account
  add files; it cannot read, delete or replace one.
- **`15.4`, the look.** The lock read back as `13.3` does, and the
  bucket's permissions read back for the worker's account. The run ends
  when either is missing, naming the line to paste by hand.
- **The header comment** names step 15. **The `done:` line** is as it
  was.

### 11.2 Files

Changed: `scripts/bootstrap-project.sh` (the header comment; the new
`15.1` to `15.4` between `14.1` and the values). `README.md` (the scripts
list: steps 2, 5, 12, 13, 14 and 15). This section. Beside the repo:
`guides/operator-guide.md` (A3; step 7, point 4; the new step 15), and
the keyholder, the worker script and the launch commands as the plan
lists them.

What each new point prints, the first time and on a later run:

| point | first run | later |
| --- | --- | --- |
| `15.1` | `bucket <project id>-share-copies: created in <region>, every file kept 365 days` | `bucket <project id>-share-copies: already` |
| `15.2` | `bucket lock: locked` | `bucket lock: already locked` |
| `15.3` | `worker may add files: roles/storage.objectCreator for <service account>` | the same |
| `15.4` | `look again: <project id>-share-copies is locked, the worker may add files` | the same |

### 11.3 Notes from the build

- **The build was made on main at dec3633**, with a clean working tree.
  `sh -n` and `dash -n` passed on the script. Nothing ran against Google:
  the first run is validator 1's (the plan's section 5).
- **Nothing differed from the plan.** The last section was 10, so this is
  11.
- **`15.4` reads the permissions without a filter.** Google's reference
  for `gcloud storage buckets get-iam-policy` lists no `--filter`; it
  takes the gcloud-wide `--flatten` and `--format`. So the policy is
  flattened on `bindings[].members` and printed as
  `value(bindings.role,bindings.members)`, one role and one member per
  line, into the log, and the line `roles/storage.objectCreator
  serviceAccount:<service account>` is looked for among them, whole.
- **Not seen yet, and to be read at that first run:** the words gcloud
  prints at `15.1` to `15.3`, and whether the flattened policy prints as
  `15.4` expects. If it does not, `15.4` ends the run although the bucket
  is right: `15.1` to `15.3` are done by then, the log holds what was
  printed, and the keyholder's own test line at its next start says
  whether the bucket takes files.
- **The worker's account may hold more than this role.** Google gives a
  VM's default account the Editor role in many projects, and its page on
  the roles says a new bucket gives the project's editors a legacy owner
  role on it. Such an account can also read the bucket, and delete a file
  once it is older than 365 days. The lock is what protects the files.
  Narrowing the account is not in this build.

## 12. The payment to the Fund and two more public reads (2026-11-27)

The doorman's part of the payment to the Fund, from
`~/Desktop/Z-TestNet/forclaude/validator-fund-payment-plan-1.md` (FINAL,
2026-11-27; the validator's `docs/schemas.md` section 35). It is plan 1
of the business pods addition. A business pod will pay its fee into the
fund. On the validators that payment is a new transaction type,
`paymentToFund`, with a field `paymentFor` that says in one word what the
payment is for. The validator that receives a payment asks the masterpod
before it takes it. And a validator answers two more public reads, both
made for the masterpod: one lists an account's payments to the fund, and
one says whether a transfer that the asker describes is written.

The validator door passes only the paths in its table, so each of the
three routes gets its line. Without the lines the door would answer `404
{ "error": "Not Found", "path" }` to every payment and to both reads
before a validator saw them.

```
POST /payment-to-fund        a body of at most 64 KB
{ payload: { accountId, transactionId, previousTransactionId,
             transactionType: "paymentToFund", amount, accountIdTo,
             createdAt, paymentFor },
  signatures: the sender's, any two pairs }

POST /list-fund-payments     a body of at most 4 KB
{ accountId, afterPosition?, limit? }

POST /confirm-transaction    a body of at most 4 KB
{ transactionId, accountId, accountIdTo, amount }
```

**`POST /payment-to-fund`** will come from the wallet's server. The door
checks it as it checks a stake at `/transfer-to-fund`
(`src/checks/transfers.js` `paymentToFundCheck`). First the shape, which
is the validator's own function, copied with its reasons
(`checkPaymentToFundShape`): the body and the payload are objects;
`accountId`, `transactionId`, `previousTransactionId`, `amount`,
`accountIdTo` and `createdAt` are strings; `transactionType` is
`paymentToFund`; `paymentFor` is a string of 1 to 32 letters and digits,
the first a letter (`/^[A-Za-z][A-Za-z0-9]{0,31}$/`), else `400
payload.paymentFor must be 1 to 32 letters and digits, the first a
letter`; and `signatures` is an object. Then the signatures, under any
two pairs: of the three signing pairs, each signature that is present is
a string that decodes and has the other half of its pair beside it, and
at least two of the pairs have signed. A break-glass signature beside
them is not looked at, as with a stake. The door keeps no list of what a
payment may be for: `businessLicense`, `businessAI` and every other word
of that form pass, and only the masterpod knows the purposes (the plan's
decisions 9 and 23). The rest is the worker's: the ids, that
`accountIdTo` is the fund, the paying account and its type, the
signatures against the account's keys, the date, the balance, and the
question to the masterpod before a payment is taken.

**`POST /list-fund-payments`** and **`POST /confirm-transaction`** are
public reads, built like the three of sections 6 and 7: no envelope and
no signature. They are made for the masterpod, which has no anos account
and no validator key to sign with (the validator's 35.3), and anybody can
send them. The door checks what the worker checks first, that the body
is an object, else `400 bad request shape` (`src/checks/reads.js`
`publicReadCheck`, the check the three public reads have). Nothing in
the body is read at the door. The fields are the worker's, refused with
its own words: `400 invalid accountId`, `invalid afterPosition` and
`invalid limit` at the first read, and `400 invalid transactionId`,
`invalid accountId`, `invalid accountIdTo` and `invalid amount` at the
second. The worker's answers are relayed as they come: `200 { asOf,
payments: [ { transactionId, position, amount, paymentFor, createdAt }
] }` from the first; `200 { written: true, type, position, writtenAt }`
or `200 { written: false }` from the second; and `503 not counted yet`
from a validator that does not count itself. The second read answers a
no with a 200 and never with a 404, because a 404 is what a door or a
validator without the route answers (the plan's decision 25).

When the routes are used. No payment of the new type can be made yet.
The masterpod's route for the validator's question, `POST
/check-fund-payment`, comes with a later plan, together with the
wallet's page, and until it exists every validator refuses every payment
of the new type (the validator's 35.2). The two reads answer at once on
a validator whose worker and doorman both run the new code. The
masterpod's own calls of them come with the later plan too. Its servers
are not on the door's list of addresses that skip the rate limit: a
doorman counts them like any caller, with a bucket of 20 refilled at 5
per second (1.1; the plan's known limit 8).

Step 2 of the plan, built 2026-11-27. Nothing else in the door changes:
the other 34 routes of the validator door, the keyholder door, the rate
limit and the relay are as they were. No new npm package, no setting and
no value of a setting changes, the registry copy is as it was, and no
file under `deploy/` changes: nginx hands every path of the port to the
door (`deploy/nginx/doorman.conf`, `location /`) and caps the port at
256k, and each route's own cap is the door's.

The pull. Each validator's doorman pulls and restarts in the round of
pulls to version 4 of the validator's code (the plan's section 6; the
validator's 35.5). It is the first round that touches the doormen. The
worker and the doorman of one validator can be done in either order.
Until both are done, the three new routes answer `404` at that
validator, and everything else works as before. A doorman on the code of
before holds nothing up between validators: it lets an approval through
that carries a payment, because of an approval's embedded transaction
the door asks only that it is an object
(`src/checks/validator-messages.js` `checkTransactionApprovalShape`;
tried by the planning chat with the door of 4cfade2). The later plan
switches the masterpod's route on only when all 25 validators, all 25
doormen and both signing servers run this plan's code (the plan's
decision 32).

The checks were `node --check` on the three files, the plan's own script
for the nine places, the comparison with the planning chat's tried copy,
and one import of the route table; and beyond the plan the real program
was started in a scratch folder (12.2). No door of the network was
touched.

### 12.1 The change

- `src/checks/transfers.js`: `paymentToFundCheck(body)`, exported, after
  `transferToFundCheck`: `checkPaymentToFundShape(body)`, then
  `checkSignaturesDecode(body.signatures, ANY_TWO_PAIRS)`, each refusal
  a 400 with its reason. `checkPaymentToFundShape`, after
  `checkTransferToFundShape`: the validator's function of that name
  (its `src/fund/fund.service.js`), copied with its reasons. Two
  constants after `TRANSFER_TO_FUND`: `PAYMENT_TO_FUND`,
  `'paymentToFund'`, and `PAYMENT_FOR`, `/^[A-Za-z][A-Za-z0-9]{0,31}$/`,
  each with a one-line comment. The header says four transaction routes,
  names `/payment-to-fund` and `checkPaymentToFundShape`, and says that
  the question to the masterpod is the worker's.
- `src/checks/reads.js`, comments only: the header counts the five
  public reads and names the two new paths with this section, and the
  JSDoc of `publicReadCheck` names the worker's five functions and the
  fields of the two new reads. No line of code changes.
- `src/doors/validator.routes.js`: the import of `paymentToFundCheck`;
  `{ method: 'POST', path: '/payment-to-fund', maxBytes: 64 * 1024,
  check: paymentToFundCheck }` after the line of `/transfer-to-fund`;
  after the line of `/get-fund-proposal`, `{ method: 'POST', path:
  '/list-fund-payments', maxBytes: 4 * 1024, check: publicReadCheck }`
  and the same line for `/confirm-transaction`, in that order; the
  comment above the public reads names sections 6, 7 and 12.
- `src/checks/account-signatures.js`, on the user's word (12.2), a
  comment only: the comment of `ANY_TWO_PAIRS`, which says who signs
  under the rule, names the payments to the fund too. No line of code
  changes.
- `README.md`: in the validator door's table, a `/payment-to-fund` row
  after the row of `/transfer-to-fund`, and rows for
  `/list-fund-payments` and `/confirm-transaction` after the row of
  `/get-fund-proposal`; the Layout line of `checks/transfers.js` names
  the new route, and the one of `checks/reads.js` says five public
  reads; the design record paragraph names this section; and in "Rate
  limits and bans" the sentence "Not the masterpod, which makes no
  outbound call" has a dated clause in brackets (12.2).
- `docs/schemas.md`: this section; 1.1's body caps bullet. The wallet
  submission routes are eleven with the new one, so 64 KB is for "the
  other ten", and the public reads at 4 KB are five, the two new ones
  named with this section.

### 12.2 Notes from the build

Where the plan was silent the simplest thing was chosen and is recorded
here; nothing in 12.1 was changed.

- **The build was made on main at 4cfade2**, the commit the plan read,
  with a clean working tree. The last section was 11, so this is 12, as
  the plan expected. The validator's step 1 was built the same evening
  and was read from its folder and then from its commit 80a2306, "The
  payment to the Fund: a transaction type of its own that says what it
  is for, asked of the masterpod by the validator that receives it; two
  public reads; the balance trigger's list is checked at the start". The
  strings the door mirrors are its: the type `paymentToFund` and the
  rule for `paymentFor` (`PAYMENT_TO_FUND` and `PAYMENT_FOR` in its
  `src/fund/fund.service.js`), the three paths (`src/fund/fund.router.js`
  and `src/reads/reads.router.js`), and `bad request shape`, the first
  check of both `listFundPayments` and `confirmTransaction` in its
  `src/reads/reads.service.js`. Its `checkPaymentToFundShape` and the
  door's copy are the same, letter for letter.
- **The nine places were put in by the plan's own script**, `edits.py`
  of the folder `validator-fund-payment-plan-1-tools` beside the plan,
  from the plan's own blocks: first into a scratch copy of the commit,
  then into the repo. Every Old block stood exactly once in its file, as
  whole lines. The script's check says that the three files are the
  commit's files with the nine places put in. They are also, byte for
  byte, the three files of the planning chat's tried copy
  (`tried-copy/doormansoftware.patch` of that folder, applied to another
  copy of the commit, then `cmp`). So what the planning chat tried with
  the real door in front of a scratch validator (point 16 of the plan's
  "What was tried") was tried with these files.
- **Nothing in the nine places differed from the plan.**
- **The caps are the plan's.** The payment has the 64 KB of the stake's
  route: a payment signed by two pairs, in hex, measured 19,321 bytes in
  the build's run, and one signed by all three 28,734. The two reads
  have the 4 KB of the other public reads: a `/list-fund-payments` body
  with all three fields measured 125 bytes, and a `/confirm-transaction`
  body 263. The header comment of `validator.routes.js`, which lists
  measured sizes, was not touched: its "a transfer or follow-up with
  three pairs 28 KB" covers the payment.
- **Where the plan left the words open.** The README's row of the
  payment has the plan's words. The two rows of the reads say what the
  door checks (an object, 400 `bad request shape`), that the read is
  public and since when, and which fields are the worker's with the
  worker's word for a bad one, in the shape of the `/get-fund-proposal`
  row; the second says "as above" for what the first spells out. The
  README's design record paragraph gained its clause at the end, in the
  manner of the clauses before it. It still names neither section 10 nor
  section 11, which it lacked before this build; the plan says to leave
  that so. In 1.1's body caps bullet the two counts changed and the two
  new paths were added with this section's number, on one line more; its
  other words are as they were. The bullet still does not name the
  catch-up build's routes, `/proof-of-ignore-vote` at 64 KB and six at
  4 KB, which it lacked before this build (6.2).
- **The opening is not one paragraph.** The plan says "the opening
  paragraph", and sections 7 and 9 have one long one. Here it is told in
  short paragraphs, with the three requests in a block, as the
  validator's section 35 tells its own. What it holds is what the plan
  lists: this plan, the validator's section 35, and the three routes
  with their bodies.
- **The dated clause in the README's "Rate limits and bans".** "Not the
  masterpod, which makes no outbound call" is build 1's sentence, and it
  stays. The plan gives the clause as: the masterpod calls the public
  reads of a validator, since 2026-11-08 the DAO stake read and since
  the day of the build the two new reads. The second half is not so yet.
  The masterpod calls `/list-dao-stakes` alone (`masterpodsoftware` at
  cbd51ce, `src/dao/validators.client.js`), and its calls of the two new
  reads come with the later plan. So the clause says that the door lets
  the two reads through since 2026-11-27, that they are made for the
  masterpod, and that it will call them once its own side is built. It
  also says one thing that the plan's clause does not: the masterpod is
  still not on the list of addresses that skip the rate limit. The old
  sentence gave "makes no outbound call" as the reason why it is not on
  it, and that reason no longer holds (the plan's known limit 8).
- **One sentence of the plan's checks is not exact.** The plan's section
  2.3 says of the import of `src/doors/validator.routes.js`: "It needs
  the settings a door starts with". It needs none, as 9.2 found for the
  same import: the table's imports reach the registry copy, read from
  the committed file, and the `canonicalize` package, and nothing of
  `src/config/env.js`. The import was run with no setting at all and
  with a door's settings, with the same answer. The plan was not
  changed.
- **One place that the plan does not name** was first left as it was
  and then changed on the user's word, given the same evening when the
  build was reported: "Yes, bring it in line". A comment only, no line
  of code. In `src/checks/account-signatures.js`, the comment of
  `ANY_TWO_PAIRS` says who signs under the rule. A payment to the fund
  signs under it too and was not named there. The comment had "transfers
  to the fund, fund proposals", and it has "transfers to the fund,
  payments to the fund (paymentToFund, docs/schemas.md section 12), fund
  proposals" now. Those are the words that the validator's file of the
  same name, which the door's is copied from, has since 80a2306, with
  this file's section number in the place of the validator's. Nothing
  else that the three routes make untrue was found. A search of `src/`,
  `deploy/`, `scripts/`, `network/testnet.env`, the README and this file
  for the stake's route and type, the fund, the public reads, the
  masterpod and the counts of routes found only the places the plan
  names, that comment, and the dated notes of the sections before this
  one, which tell what was true when they were written. After the change
  `node --check` passed on the file, its lines that are no comment were
  the commit's, the checks below were run once more with the same
  answers, and the real program was started once more as told below,
  with the same 62 answers.
- **Checks.** `node --check` passed on the three files, on Node 24.22.0.
  One import of `src/doors/validator.routes.js` from the shell printed
  the three new rows: `POST /payment-to-fund`, 65536 bytes,
  `paymentToFundCheck`, row 4 of 37, after `/transfer-to-fund` and
  before `/fund-proposal`; `POST /list-fund-payments` and `POST
  /confirm-transaction`, 4096 bytes each, `publicReadCheck`, rows 22 and
  23, after `/get-fund-proposal` and before `/transaction-approval`.
  Each row is frozen, and each path stands once in the table. The same
  import in a copy of 4cfade2 printed 34 routes and none of the three.
- **Beyond the plan, the real program was started.** In a scratch folder
  outside the repo the door was started by its own `src/server.js`,
  once from a copy of the working tree and once from a copy of 4cfade2,
  each on 127.0.0.1 with ports of its own and a machine file made for
  the run. Behind both stood a stand-in for the worker, which answers
  every POST with the count and the hash of the bytes it got. No
  validator ran. The signatures were zero bytes of the right lengths,
  which the door only decodes. 62 requests, every answer as expected, 57
  of them through the door of the working tree. Passed on there, the
  stand-in getting the very bytes that were sent: a payment signed by
  two pairs and one signed by all three, with `businessLicense`,
  `businessAI`, a word of one letter, a word of 32 characters and a word
  that nobody knows, and one with a field beside the others that the
  door does not know. Refused at the door with the worker's reason,
  never reaching the stand-in: `paymentFor` with a space, with a hyphen,
  with a line end after the word, of 33 characters, starting with a
  digit, empty, left out, a number and a list; a stake and a plain
  transfer at this route (`payload.transactionType must be
  "paymentToFund"`); no `amount`, no `createdAt`, an `accountIdTo` that
  is a number; no signatures; one pair alone, and the break-glass pair
  alone (`signatures must come from at least 2 of the key pairs key1,
  key2 and walletKey`); half a pair; a signature that does not decode; a
  body that is a list, has no payload or is sent as `text/plain`.
  Refused with the door's own two answers, which are not the worker's: a
  body that is not JSON (400 `invalid JSON`) and a body above 64 KB (413
  `request body too large`). A payment sent to `/transfer-to-fund` or to
  `/anos-transfer` was refused for its type, and each of those two
  routes still passed its own type, as `/list-dao-stakes` and
  `/get-fund-proposal` passed their bodies. Both new reads passed with
  their fields and with `{}`, and `/list-fund-payments` with a bad
  `accountId` too, since the fields are the worker's to refuse. At the
  reads a list, `null`, a text and a body sent as `text/plain` were 400
  `bad request shape`, a body that is not JSON was 400 `invalid JSON`,
  a body of 4,096 bytes passed, and bodies above that were 413, one of
  them of 4,097 bytes. `POST /pay-fund`, `POST /get-transaction`, `GET
  /list-fund-payments` and `POST /payment-to-fund/x` were 404. `OPTIONS
  /payment-to-fund` was passed on with no body, and the stand-in's
  answer came back with its header. The door's log had its four boot
  lines and one `refused` line for each of the 34 refusals, and no line
  for a request it passed on or answered with a 404. Its `GET /health`
  answered 503 `degraded`, since the Mac of the build has no
  certificate, with the stand-in's health embedded. Through the door of
  4cfade2 the three routes were `404 { "error": "Not Found", "path" }`,
  and a stake and `/list-dao-stakes` passed as before.
- **Beyond the plan, the two tables side by side.** The 37 paths of the
  door's table are the 37 `POST` paths the validator's routers serve at
  80a2306, no more and no fewer.
- **Not tried in this build.** A door of the network, nginx in front of
  the door, and a doorman's restart on its VM. The three routes in front
  of a real validator: the planning chat tried that with these same
  three files, where a payment was written on five scratch validators
  through the door and both reads answered through it. A payment that
  the real masterpod allows: its route does not exist yet. The doormen
  are not in the rig on the Mac of the build (`~/Desktop/Z-local`), so
  this step had no run there.
- **No door of the network was touched**, nothing was sent to a
  validator, a doorman or a signing server, and no test script or
  fixture was written into the repo.
