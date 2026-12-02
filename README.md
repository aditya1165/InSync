# Context-Aware API Catch-up

CAAC helps frontend developers see which recent API changes affect an assigned task, locate the Slack decisions behind them, and review the evidence before acting. Increment 1 runs the approved scenarios from bundled fixtures. It uses one Fastify process and a local SQLite database.

## Run locally

Use Node.js 24 and install the dependencies. A source build of better-sqlite3 also needs Python, Make, and a C++ compiler.

```sh
npm ci
npx vite build
export ACCESS_CODE="<participant code>"
export ADMIN_CODE="<different facilitator code>"
export SESSION_SECRET="$(openssl rand -hex 32)"
MODE=fixture HOST=127.0.0.1 PORT=8080 node server/main.ts
```

Visit `http://localhost:8080`, enter the participant code, choose Alex, and select **Build profile settings component**. The server uses memory by default with this command. Set `DATABASE_FILE` to a local SQLite file if you want to keep state across restarts.

The fixture includes Catch-up, Decisions & links, Review queue, and Dependencies. The [scenario runbook](docs/runbooks/scenario-runbook.md) describes the expected outcomes and the three variants.

## Facilitator reset

Sign in with the participant code and visit `/facilitator`. Enter the facilitator code. Keep the mode on **Fixture**, choose **None**, **5a**, or **5b**, and set the study persona when needed. Reset loads the selected baseline and requires existing participants to reselect their persona. Use a fresh browser session between participants if you want separate study log entries.

## Container and offline check

```sh
docker build -t caac-increment-1:local .
docker run --rm --network none \
  --mount "type=bind,src=$PWD/scripts/offline-fixture-smoke.ts,dst=/app/offline-fixture-smoke.ts,readonly" \
  caac-increment-1:local node offline-fixture-smoke.ts
```

The offline check runs the production entry point on the container’s loopback, loads the SPA, completes the first Catch-up, and verifies the saved cards after restarting the process. For an interactive laptop demo, publish port 8080 only to loopback and mount a local directory or volume at `/data` with a regular `.volume-marker` file created before startup. The bundled fixtures, fonts, and scripts let the demo run with the laptop disconnected.

## Hosted configuration

Run one instance and attach a persistent volume at `/data` before starting it. Keep the marker on that volume and keep `DATABASE_FILE`, if set, on the same volume. Provide `ACCESS_CODE`, `ADMIN_CODE`, and `SESSION_SECRET` through the host’s secret configuration. Use a signing secret of at least 32 bytes and select a different value for each credential.

On Railway, use one service in a dedicated environment with a single public HTTPS domain and no public TCP proxy. Set `INGRESS_MODE=railway-edge` and set `PUBLIC_ORIGIN` to that domain's canonical HTTPS origin without a trailing slash. Unset `TRUSTED_PROXIES`. Mutations require the configured `Host` and `Origin`. The existing limiters use the `X-Real-IP` value set by the public edge. Review the ingress design before adding services or other traffic paths to the environment. [Railway ingress design](docs/experiments/e6-host-check.md#increment-1-railway-ingress)

For a host with an explicitly trusted proxy, leave `INGRESS_MODE` and `PUBLIC_ORIGIN` unset. Terminate TLS at the proxy and set `TRUSTED_PROXIES` to its IP or CIDR so the forwarded scheme and client IP are trustworthy.

The hosted fixture runs on Railway Limited Trial. The handover record includes the deployed walkthrough and SQLite persistence checks. [Hosted fixture](https://caac-fixture-production.up.railway.app/) · [Increment 1 handover](docs/experiments/increment-1-acceptance.md)

## Verification

```sh
npx playwright install chromium
npm run gate
gitleaks dir --redact .
gitleaks git --log-opts=--all --redact .
```

The [Increment 2 live-data checklist](docs/plans/increment-2-live-data.md) covers sandbox setup and verification. In live mode, OpenAI receives the request data and may retain it under its own [data controls](https://developers.openai.com/api/docs/guides/your-data). The Railway trial started December 1, 2026. The workspace owner plans to revoke the Slack sandbox app’s token on **December 8, 2026**.
