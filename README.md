# doormansoftware

The doorman: the second VM in each operator's project, the one with the static external IP, in front of the worker VM that runs the validator (anossoftware) and the keyholder (keyholdersoftware). nginx on it terminates TLS on ports 3000 and 3200 and hands each request to a Node app on localhost, the door, which checks the request's shape, size and signatures against a route table, forwards the good ones to the worker over the internal IP, holds the connection open until the worker answers, and relays the answer. Everything else is refused at the door with the worker's own status codes and reasons. The doorman is also the worker's only way out: the worker has no external IP and routes its outbound traffic through the doorman, which masquerades it, so every call a validator makes leaves from its registry IP. The doorman rate limits by source IP, bans through fail2ban, caps its own monthly internet egress, and renews a Let's Encrypt certificate for its IP every three days.

What it does not do: it checks no account. It has no database, holds no account keys and verifies no transfer, follow-up or signed read against an account; it verifies only what it has keys for, validator-to-validator messages against the registry copy and create-account submissions against the keys in their own payload. Everything else passes on shape, size and decoding, and the worker verifies it. The protocol, the tables, the routes and the worker's code are untouched by it.

## Requirements

- Debian 13 (the doorman VM: `e2-small`, IP forwarding on, network tag `doorman`)
- nginx (Debian 13's 1.26), fail2ban, nftables, from Debian's packages
- Node.js 24 or newer, from NodeSource
- acme.sh 3.1.6, installed from a git clone as root (Debian's certbot 4.0.0 cannot issue IP certificates)

## Scripts

How a script works, what it refuses and what it prints is told in the comment at the top of its file in `scripts/`.

| Command | What it does |
| --- | --- |
| `npm start` | Runs both doors; it loads `network/testnet.env`, then `.env`. |
| `npm run dev` | The same, and starts again when a file changes. |
| `npm run setup -- --worker-ip <ip>` | Once, on the VM: writes `.env` with the one line `WORKER_IP`. It refuses an address outside the private ranges, and writes nothing when the file exists. |
| `sudo sh scripts/install-system-files.sh` | Puts every file of `deploy/` in place and starts or reloads what reads it, then restarts the door. Safe to repeat. |
| `scripts/bootstrap-doorman.sh` | On the doorman VM, as root: the whole set-up in one run, and on every later run the pull and the restart. |
| `scripts/bootstrap-project.sh` | In Cloud Shell: the project side of an operator's two VMs: the network, the worker's disk, Cloud KMS, the worker's backups, the two buckets and the budget. |

## What the door checks

One Node process, two listeners on 127.0.0.1: 8000, the validator door, forwarding to `WORKER_IP:3000`, and 8200, the keyholder door, forwarding to `WORKER_IP:3200`. Each door has a route table of `POST` paths, each with a largest body and a check. In order, for every request: the rate limit; `GET /health`, which the door answers itself (the part "Health"); `OPTIONS` on a path in the table, forwarded with no body and no checks so a browser's CORS preflight gets the worker's answer; a `POST` to a path in the table, read as bytes up to its cap, parsed as JSON when the `Content-Type` is `application/json`, checked, and forwarded as the original bytes; anything else, 404. A pass forwards the bytes the caller sent, never a re-serialization, so the canonical form the worker hashes and verifies is exactly what the wallet produced. Every check mirrors the worker: the same shape function, copied, with the same reason strings, then decoding and, for the two kinds the door has keys for, verification.

One row for each route that a door lets through: its path, the largest body, what the door checks. A route is a `POST` unless its row says `GET`. The fields of each shape and the reason of each refusal are in the shape functions of `src/checks/`, whose refusals name them; what stays the worker's is in the comments there and in the two route tables in `src/doors/`. KB is 1024 bytes. "Any two pairs" means at least two of the account's three signing pairs, both halves of each. An active row is a row of the registry copy whose `active` is true.

### Both doors

| Route | Largest body | What the door checks |
| --- | --- | --- |
| `GET /health` | no body | Nothing: the door answers it itself, with the worker's own health inside. |

### The validator door, port 3000

| Route | Largest body | What the door checks |
| --- | --- | --- |
| `/create-account` | 96 KB | The shape; each of the eight public keys and each signature decodes, and each signature verifies against its key over the canonical payload. |
| `/anos-transfer` | 64 KB | The transfer shape, one of six types; each signature present decodes; any two pairs, or for a `breakGlassTransfer` the break-glass pair alone. |
| `/transfer-to-fund` | 64 KB | The transferToFund shape; each signature present decodes; any two pairs. |
| `/payment-to-fund` | 64 KB | The paymentToFund shape, with the form of `paymentFor`; each signature present decodes; any two pairs. |
| `/fund-proposal` | 64 KB | The fundProposal shape, payouts included; each signature present decodes; any two pairs. |
| `/attestation` | 64 KB | The follow-up shape of kind `attestation`, signer `attestorId`; each signature present decodes; any two pairs. |
| `/assisted-transfer-cancel` | 64 KB | The follow-up shape of kind `assistedTransferCancel`, signer `accountId`; each signature present decodes; any two pairs. |
| `/locked-transfer-cancel` | 64 KB | The follow-up shape of kind `lockedTransferCancel`, signer `accountId`; each signature present decodes; any two pairs. |
| `/break-glass-cancel` | 64 KB | The follow-up shape of kind `breakGlassCancel`, signer `accountId`; the signatures decode; the break-glass pair alone. |
| `/guardian-vote` | 64 KB | The follow-up shape of kind `guardianVote`, signer `guardianId`; each signature present decodes; any two pairs. |
| `/escrow-signature` | 64 KB | The follow-up shape of kind `escrowSuccess`, `escrowCancel`, `escrowDispute` (signer `accountId`) or `escrowVerdict` (signer `arbitratorId`); any two pairs. |
| `/get-account` | 16 KB | The signed envelope with `accountId` and both signatures; `ecdsa` decodes as P-256 and `mldsa` as ML-DSA-87. |
| `/list-transactions` | 16 KB | The same check as `/get-account`. |
| `/list-escrows` | 16 KB | The same check as `/get-account`. |
| `/get-assisted-transfer` | 16 KB | The same check as `/get-account`. |
| `/get-locked-transfer` | 16 KB | The same check as `/get-account`. |
| `/list-assisted-transfers` | 16 KB | The same check as `/get-account`; the attestor's stake is the worker's. |
| `/list-disputed-escrows` | 16 KB | The same check as `/get-account`; the attestor's stake is the worker's. |
| `/list-dao-stakes` | 4 KB | The body is an object. A public read: no envelope, no signature, and nothing in the body is read at the door. |
| `/list-fund-proposals` | 4 KB | The same check as `/list-dao-stakes`; every field of the body is the worker's. |
| `/get-fund-proposal` | 4 KB | The same check as `/list-dao-stakes`; every field of the body is the worker's. |
| `/list-fund-payments` | 4 KB | The same check as `/list-dao-stakes`; every field of the body is the worker's. |
| `/confirm-transaction` | 4 KB | The same check as `/list-dao-stakes`; every field of the body is the worker's. |
| `/transaction-approval` | 96 KB | The message's shape; `originatingValidator` is an active row; `signature.key` decodes and verifies against that row's key over the canonical payload. |
| `/proof-of-acceptance` | 64 KB | As `/transaction-approval`; every receipt has the approved receipt's shape and a `signature.key` that decodes. Receipts are not verified at the door. |
| `/attachment-approval` | 64 KB | As `/transaction-approval`, with the attachment approval's shape. |
| `/proof-of-attachment-acceptance` | 64 KB | As `/proof-of-acceptance`, with the attachment shapes. |
| `/ready-announcement` | 4 KB | The leader call's shape; `leader` is an active row, and its signature verifies. Whether it is the leader is the worker's. |
| `/official-list` | 256 KB | As `/ready-announcement`, with `transactionIds` an array of digests; about 3,900 ids fit. |
| `/final-declaration` | 256 KB | As `/official-list`, with `nextLeader` a positive integer. |
| `/chain-links` | 4 KB | The chunk read's shape; `validator` is an active row, and its signature verifies. The cap on `limit` and whether the asker may ask are the worker's. |
| `/ignore-vote` | 4 KB | The vote request's shape; `startedBy` is an active row, and its signature verifies. Whether it may start the vote, the floor and the vote are the worker's. |
| `/proof-of-ignore-vote` | 64 KB | The proof's shape; `startedBy` as in `/ignore-vote`; every receipt has the vote's shape and a `signature.key` that decodes. Receipts are not verified. |
| `/no-answer-report` | 4 KB | The report's shape; `reporter` is an active row, and its signature verifies. |
| `/join-request` | 4 KB | The join request's shape; `validator` is an active row, ignored or not, and its signature verifies. The leader, the hold and the tails are the worker's. |
| `/held-rows` | 4 KB | The shape, with `table` one of the five holding tables; `validator` as in `/join-request`. The cap on `limit` and the join in progress are the worker's. |
| `/ready` | 4 KB | The ready's shape; `validator` as in `/join-request`. The leader, the hold and the tails are the worker's. |
| `/tables-rows` | 4 KB | The read's shape, with `table` one of the five holding tables; `validator` is an active row, and its signature verifies. The rest is the worker's. |

A worker's answer is relayed whole, whatever its size: a chunk of `/chain-links` with a hundred account creations is about six megabytes, and a page of `/held-rows` or of `/tables-rows` holds up to a hundred rows with their attachments.

### The keyholder door, port 3200

Shape and size only, since the keys of every level live elsewhere.

| Route | Largest body | What the door checks |
| --- | --- | --- |
| `/get-keyholder-public-key` | 32 KB | Nothing: the worker does not read the body. |
| `/get-owner` | 32 KB | Nothing: the worker checks the shape itself. |
| `/receive-share` | 32 KB | The envelope with signer `anopodId`; both signatures are there and decode. |
| `/get-security-bucket-one-key` | 32 KB | The envelope with signer `accountId`; both signatures are there and decode. |
| `/get-security-bucket-two-key` | 32 KB | The same check as `/get-security-bucket-one-key`. |
| `/get-public-ledger-id` | 32 KB | The same check as `/get-security-bucket-one-key`. |
| `/get-break-glass-key` | 32 KB | The envelope with signer `yubikey`; the `ecdsa` signature is there and decodes, and no `mldsa` is asked for. |
| `/get-backup-code` | 32 KB | The same check as `/get-break-glass-key`. |
| `/decrypt-break-glass-key` | 32 KB | The same check as `/get-break-glass-key`. |
| `/decrypt-backup-code` | 32 KB | The same check as `/get-break-glass-key`. |

### What the doorman itself answers

nginx caps each port at its largest route (256k and 32k) before the door sees the body. The answers a caller can get from the doorman itself, each a JSON body:

| Status | Body | When |
| --- | --- | --- |
| 400 | `{ "error": "<the worker's reason>" }` | a route's check failed: the shape, a decoding, a signature, a sender that is no active row; `{ "error": "invalid JSON" }` when the body is not JSON |
| 401 | `{ "error": "bad signature" }` | a signed envelope whose signature does not decode |
| 404 | `{ "error": "Not Found", "path": "<path>" }` | a path or method not in the table, the worker's `GET /` included |
| 413 | `{ "error": "request body too large" }` | over the route's cap (the door) or the port's cap (nginx) |
| 429 | `{ "error": "too many requests" }`, `Retry-After: 1` | the source IP's bucket is empty |
| 502 | `{ "error": "worker unavailable" }` | the worker did not answer |
| 504 | `{ "error": "worker timeout" }` | the worker took more than `WORKER_TIMEOUT_SECONDS` |

Everything else is the worker's own answer, relayed with its status and headers, CORS headers included.

What the door logs, to the journal: at boot, `Doorman for worker <WORKER_IP>`, `Registry <16 hex>, <n> active, <k> IPs allowlisted`, `Validator door listening on http://127.0.0.1:8000 for <WORKER_IP>:3000` and the same for the keyholder door; per request, one line for a refusal, `refused <ip> <method> <path> <status>: <reason>`, and `worker <port> <message>` for a 502 or 504. Nothing for a forwarded request and nothing for a 429: nginx's access log, `/var/log/nginx/doorman-access.log`, has every request with its status. A boot that fails exits 1: a registry file that does not pass prints `Registry failed: <message>`, and a setting that does not pass throws an error whose message names it. systemd restarts the door every five seconds until the file is fixed.

## Rate limits and bans

Per source IP and per port, a token bucket of `RATE_BURST` (20) tokens refilled at `RATE_PER_SECOND` (5); a request takes one, and an empty bucket answers 429 with `Retry-After: 1`. The source IP is the `X-Real-IP` header nginx sets. Allowlisted IPs skip the bucket: every doorman IP read from the active rows of the registry copy, plus the `ALLOWLIST_IPS` line of `network/testnet.env`, the wallet proxy servers' own public IPs. Not the masterpod: it calls a validator through that validator's doorman for three public reads, `/list-dao-stakes`, `/list-fund-payments` and `/confirm-transaction`, and a doorman counts it like any caller. And not a load balancer's address, since a Hetzner server's outbound traffic leaves from the server's own IP. The limiter lives in the Node door rather than in nginx because the allowlist is dynamic.

fail2ban reads nginx's access log through the jail `doorman-429` (`deploy/fail2ban/`): an IP that collects 20 answers of 429 within 60 seconds is banned for 10 minutes on every port, through nftables. An allowlisted IP never gets a 429, so it is never banned. Debian's sshd jail is off: port 22 only ever sees the IAP range.

```bash
sudo fail2ban-client status doorman-429
sudo fail2ban-client set doorman-429 unbanip <ip>
```

## The egress quota

A named nftables quota, `egress-month`, of 100 GB (102400 mbytes) in `deploy/nftables.conf`, checked in a postrouting rule for every packet to an address outside the private ranges, the link-local range (the metadata server) and the IAP range (SSH). Everything billed as internet egress counts, the worker's calls through the NAT included; once the month's quota is used the packets are dropped and the validator goes dark until the timer `doorman-quota-reset.timer` resets the count at 00:05 on the 1st of each month. SSH through IAP and the worker path survive a trip; renewals, updates and the validator itself do not, and the health sweep then shows the validator unreachable. About 12 US dollars a month at the premium tier's 0.12 dollars per GB. Each operator's project also has a Cloud Billing budget with email alerts, for visibility; the Cloud Shell script makes it (operator guide, step 14).

```bash
sudo nft list quota inet doorman egress-month
sudo nft reset quota inet doorman egress-month
```

## Health

`GET /health` on both ports, answered by the door itself, through the rate limit like every other request:

```json
{
  "status": "ok",
  "uptime": 123.4,
  "doorman": {
    "version": { "commit": "abc1234", "tag": null },
    "registry": { "hash": "<64 hex>", "active": 1 },
    "certificate": { "notAfter": "2026-11-03T12:00:00.000Z", "daysLeft": 5.3 }
  },
  "worker": { "...the worker's own /health JSON, or null..." }
}
```

`version` is the commit and tag of the checkout. `registry.hash` is the hash the validator computes over the same rows, so a sweep sees when the two copies drift. `certificate` is read from `TLS_FULLCHAIN_FILE`, null until one is issued. `worker` is the worker's `/health` on that port, fetched with `HEALTH_TIMEOUT_SECONDS`, null when it does not answer or does not answer JSON. `status` is `ok` with 200 when the worker answered 200 and the certificate has more than 2 days left, else `degraded` with 503, which is how a failed renewal shows: acme.sh renews on day 3 of the certificate's 6.7, so under 2 days left means two renewals failed.

## Settings

Two env files, loaded in this order by `npm start` and by the systemd unit (`node --env-file=network/testnet.env --env-file=.env src/server.js`); where both name a setting the later file wins. `src/config/env.js` reads them once at boot, and a missing or wrong setting stops the start. The checks of a setting and why it is there are in the comment above it in that file.

- `network/testnet.env`, committed: every value that is the same on every doorman. No secrets. Each line has a comment.
- `.env`, git-ignored: what differs per machine, one line, written by `npm run setup -- --worker-ip <ip>`. `.example.env` shows it.

The default is what the code takes when neither file names the setting. `WORKER_IP` is the one machine value, in `.env`; the shared file names every other setting.

| Setting | Default | What it sets |
| --- | --- | --- |
| `WORKER_IP` | none: required | The worker VM's internal IP: where both doors forward to. |
| `WORKER_VALIDATOR_PORT` | `3000` | The validator's port on the worker. |
| `WORKER_KEYHOLDER_PORT` | `3200` | The keyholder's port on the worker. |
| `DOOR_VALIDATOR_PORT` | `8000` | Where the validator door listens on 127.0.0.1; nginx proxies its port 3000 to it. |
| `DOOR_KEYHOLDER_PORT` | `8200` | Where the keyholder door listens on 127.0.0.1; nginx proxies its port 3200 to it. |
| `RATE_PER_SECOND` | `5` | The tokens that a source IP's bucket gets back each second, per door. |
| `RATE_BURST` | `20` | The size of that bucket. |
| `WORKER_TIMEOUT_SECONDS` | `600` | How long a forwarded request waits for the worker's answer. |
| `HEALTH_TIMEOUT_SECONDS` | `5` | How long the health check's fetch of the worker's own health waits. |
| `TLS_FULLCHAIN_FILE` | `/etc/doorman/tls/fullchain.pem` | The certificate chain that acme.sh installs; the health check reads from it when the certificate runs out. |
| `ALLOWLIST_IPS` | none: required | IPv4 addresses that skip the rate limit, with commas between: the wallet proxy servers' own public IPs. The server adds the doormen of the registry itself. |

`src/config/env.js` checks all of them at boot: `WORKER_IP` as an IPv4 address, `ALLOWLIST_IPS` as a list of IPv4 addresses with at least one item, the ports, rates and timeouts as positive integers when set. A value still `<fill in>` is refused by name: `ALLOWLIST_IPS is still "<fill in>": fill it in network/testnet.env or .env`.

The four port numbers are also in `deploy/nginx/doorman.conf`, which nginx reads without any env file: its `listen 3000` and `listen 3200` and its two `proxy_pass` lines to 8000 and 8200. Change them in both places.

The registry has no setting: `network/testnet.registry.json`, committed, is the same file as anossoftware's, kept equal by committing every registry change to both repos, and is read from that path and nowhere else. The door refuses to boot while it does not pass (a row still `<fill in>`, a url whose host is not an IPv4 address), like the validator.

## The doorman VM

The bootstrap script does steps 1 to 5 below in one run, prints one line per step and `done`, and is run again, with nothing after the script name, once your registry row is in and for every update (operator guide, Part A):

```bash
curl -fsSLO https://raw.githubusercontent.com/Anosphere/anosvalidatornode/main/scripts/bootstrap-doorman.sh && sudo sh bootstrap-doorman.sh --worker-ip <worker internal ip> --doorman-ip <doorman static ip> --email <your email>
```

The steps below are the same work by hand.

Before the VM: the project side, in the operator guide's Network section (`guides/operator-guide.md`, kept beside the programs' folders and not in this repository, step 2): the static IP, IP forwarding, the tags, the firewall rules, the route, SSH through IAP, the budget. The doorman VM is Debian 13 with unattended upgrades on (`systemctl status unattended-upgrades`), `e2-small`, IP forwarding on, tag `doorman`. Then, over `gcloud compute ssh banker@doorman --zone <zone> --tunnel-through-iap` (operator guide, step 2, point 10: the login user `banker`, the same on every VM), in this order.

1. Packages:

```bash
sudo apt update
sudo apt install -y nginx fail2ban nftables git
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo bash -
sudo apt install -y nodejs
```

2. The service user and the repo, then the one machine value:

```bash
sudo useradd --system --create-home --home-dir /opt/doorman --shell /bin/bash doorman
sudo -iu doorman
git clone https://github.com/Anosphere/anosvalidatornode.git /opt/doorman/doormansoftware
cd /opt/doorman/doormansoftware && npm ci
npm run setup -- --worker-ip <the worker's internal IP>
exit
```

3. System files, first pass: the NAT, the egress quota, fail2ban, nginx on port 80, the units. The script reports that the TLS site was skipped, since there is no certificate yet. From this moment the worker has its outbound path.

```bash
cd /opt/doorman/doormansoftware && sudo sh scripts/install-system-files.sh
```

4. The certificate, as root:

```bash
sudo -i
git clone --depth 1 --branch 3.1.6 https://github.com/acmesh-official/acme.sh.git /root/acme.sh-src
cd /root/acme.sh-src && ./acme.sh --install -m <your email>
/root/.acme.sh/acme.sh --set-default-ca --server letsencrypt
/root/.acme.sh/acme.sh --issue --server letsencrypt -d <doorman static ip> -w /var/www/acme --cert-profile shortlived --days 3
/root/.acme.sh/acme.sh --install-cert -d <doorman static ip> --ecc --key-file /etc/doorman/tls/key.pem --fullchain-file /etc/doorman/tls/fullchain.pem --reloadcmd "chmod 600 /etc/doorman/tls/key.pem && systemctl reload nginx"
exit
```

   acme.sh installed a daily cron in root's crontab; it renews the certificate on day 3 and runs the reload command. `acme.sh --list` shows a renewal date computed for a 90-day certificate, which is wrong for this one; the health's `daysLeft` is right. The key is root's, mode 0600, in a file the install script created owner-only before it existed; nothing in this repo reads it.

5. System files, second pass: the TLS site, and the doorman unit restarted:

```bash
cd /opt/doorman/doormansoftware && sudo sh scripts/install-system-files.sh
journalctl -fu doorman
curl -k https://127.0.0.1:3000/health
curl -k https://127.0.0.1:3200/health
```

   The door boots whether or not your own registry row is in yet, since every row of the committed registry is filled: the journal shows the four boot lines, and health answers 503 `degraded` with `worker: null` until the worker is up; `-k` only because the certificate names the public IP, not 127.0.0.1. With your row pulled and the door restarted (operator guide, step 9), the boot line names the new count. From your own machine, `curl https://<doorman static ip>:3000/health` verifies the certificate.

6. The worker, per the operator guide. Once it runs, both health answers carry the worker's own health and the status turns `ok`. The address for the registry is `https://<doorman static ip>:3000`.

Checking later: `sudo nft list quota inet doorman egress-month`, `sudo fail2ban-client status doorman-429`, `sudo tail /var/log/nginx/doorman-access.log`, `journalctl -u doorman`.

## Updating

The doorman line of "The doorman VM" above, with nothing after the script name, does all of this and prints the result. By hand: as `doorman`, `git pull` in `/opt/doorman/doormansoftware`, `npm ci` when `package-lock.json` changed, then `sudo systemctl restart doorman`; when the pull touched `deploy/`, `sudo sh scripts/install-system-files.sh` instead, which restarts the door itself. A registry change arrives the same way, in both repos: pull and restart on the doorman, pull and restart on the worker.

## Where things are

```
src/
  server.js        starts: the settings and the registry first, the boot lines, the two doors on 127.0.0.1, a clean shutdown
  config/          the settings, read and checked once at the start
  registry/        the registry copy, read and checked at the start: the validators' keys, the doormen's IPs, the hash
  limit/           the token bucket of each source IP, with the allowlist
  door/            one door: its Express app, the relay to the worker, the health check, the log line of a refusal, the 404 and the handler of an error
  doors/           the two route tables: validator.routes.js for port 3000, keyholder.routes.js for port 3200
  checks/          what a route's body has to pass: create-account, the transfers, the follow-ups, the reads, the validators' messages, the keyholder's envelopes
  crypto/          bytes, SHA-256, canonical JSON and the two signatures: copies of anossoftware's
  util/            the helper of the shape checks, the shape of a refusal, and the commit and tag that the health check answers: copies of anossoftware's
scripts/           the scripts of the part "Scripts"
network/
  testnet.env                   every value that is the same on every doorman, committed
  testnet.registry.json         the registry copy, the same file as anossoftware's, committed
deploy/
  doorman.service               the door's systemd unit, the same on every doorman
  doorman-quota-reset.service   resets the egress quota
  doorman-quota-reset.timer     runs it at 00:05 on the 1st of each month
  nginx/                        port 80 for the ACME challenge alone; ports 3000 and 3200 with TLS, the caps, the timeouts, the access log and the proxy
  nftables.conf                 the NAT for the worker, and the egress quota
  sysctl-doorman.conf           IP forwarding on
  fail2ban/                     the jail doorman-429 and its filter; the sshd jail off
docs/              old papers, frozen: see the last part
.example.env       the one machine line, with its comment
```

One timer of systemd belongs to the doorman, `doorman-quota-reset.timer`; the Node process has none but the pruning of idle rate-limit buckets. The process calls one place, the worker, over the internal IP (`src/door/forward.js` and `src/door/health.js`).

## Old papers

`docs/schemas.md` was the design record until December 2026: the decisions, the files and the notes from each build. It is frozen: nothing is added to it, and where it and the code differ, the code is right.
