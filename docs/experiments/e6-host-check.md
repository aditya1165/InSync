# E-6 host check

The probe image builds with `docker build --target e6-probe -t caac-e6:local .`. The local API test verified failure without the volume marker, a signed HttpOnly, Secure, SameSite=Lax cookie, HTTPS and cache headers, and persistence across two instances opened against the same database.

## Railway Limited Trial · December 1, 2026

The owner authorized the E-6 probe. The probe runs in its own Railway project with one replica in Railway's IAD region and a 500 MB volume at `/data`. The first deployment refused to start when the marker was missing. A one-time bootstrap wrote `.volume-marker` only after verifying the mounted volume. Later deployments used the repo's original probe entry point. Only probe source and its runtime dependencies were uploaded. [Hosted probe](https://e6-probe-production.up.railway.app/)

| Check | Hosted result |
|---|---|
| HTTPS and headers | Valid TLS, HTTP redirects with `301`, and HSTS reaches the browser. The session cookie is `HttpOnly`, `Secure`, and `SameSite=Lax`. Counter reads set `Cache-Control: no-store`. |
| One replica and startup guard | Railway's deployment manifest reports one replica. The missing-volume refusal was observed in the hosted startup logs. |
| Browser sign-in and reload | Chrome and Firefox succeeded. The owner confirmed Safari kept the counter visible after reload. Chrome also returned an intermittent HTTP 403 before sign-in completed. |
| Reliable sign-in | **Failed.** Valid same-origin requests returned 14 successful sign-ins and six `403 Origin must match` responses in a 20-request check. |
| Polling and writes | Chrome received 150 counter responses in 60 seconds, all `200` and `no-store`. The six successful writes appeared in the other session in 791, 376, 323, 373, 344, and 184 ms. Retries were needed after one sign-in refusal and three write refusals. |
| SQLite persistence | **Passed.** The counter was `9` before both redeploys and still `9` after each. The service returned to a verified HTTPS response in 27.9 s and 23.3 s, respectively, and each deployment reported one replica. |

The deployed probe used an exact allowlist of the Railway proxy peer addresses observed in HTTPS traffic. Railway's public edge sets the forwarded protocol, and the probe only accepts that header from a configured peer. Railway does not publish stable proxy peer addresses. The observed allowlist is insufficient to give the real app a reliable, supported configuration for same-origin checks and per-IP access limits. [Railway proxy guidance](https://station.railway.com/questions/supported-proxy-trust-configuration-for-a-198549e9)

## Fixed-origin probe · December 1, 2026

The owner approved testing the probe. Railway deployment `deb5d274-c224-48ac-bb22-816021f5b86b` used the existing service and `/data` volume. The CLI showed one service, one public domain, one replica and zero public TCP proxies. The active workspace was unverified and trialing with about $5 in credit remaining. [Railway Limited Trial](https://docs.railway.com/pricing/free-trial) · [Hosted probe](https://e6-probe-production.up.railway.app/)

| Check | Result |
|---|---|
| HTTPS and session | Valid TLS, `301` to HTTPS, HSTS, and a signed `HttpOnly`, `Secure`, `SameSite=Lax` cookie. Chrome 158 signed in and reloaded successfully on the fixed-origin build. Safari and Firefox passed on the earlier build with the same session implementation. The owner waived the Firefox rerun and approved Chrome for the remaining hosted browser checks after Safari WebDriver could not start a session. |
| Fixed same-origin checks | 40 of 40 valid sign-ins succeeded on the first attempt, including 20 with unrelated forwarded scheme and host headers. Eight missing, null, insecure or foreign Origin requests returned `403` across sign-in and counter writes. The wrong Host was rejected by Railway with `404`. The offline container also rejected a wrong Host in the app itself. |
| Client-IP and limits | A signed-in test route reused the app's limiter with a four-attempt per-IP cap. From one public connection, four requests returned `204`, then two returned `429` as the caller-supplied IP values changed. A request with duplicate `X-Real-IP` headers also returned `429`. The offline container rejected absent or malformed IPs, allowed independent buckets for distinct IPs, normalized IPv6 and mapped IPv4 addresses, and enforced the global cap. The browser-facing test used one public network. |
| Polling and writes | The first run completed every write but reported a browser observation over 1 s. The timed rerun returned 150 `200`, `no-store` polls in 60 s at a 400 ms interval. All six writes appeared in the second session within 798 ms. A second rerun timed the actual DOM updates and again returned 150 `200`, `no-store` polls. Its six writes appeared after 801, 196, 196, 267, 220 and 263 ms. Neither rerun needed sign-in or write retries. |
| Volume and persistence | The original missing-marker startup refusal remains valid. The counter was `9` before the fixed-origin upload and still `9` after it. After the polling checks, the counter stayed at `27` through redeployments `80751a76-b43d-4731-9b2f-d4b64b1a6a24` and `55c1efed-57c9-4a0a-ad6b-8492caa892ca`. The first verification sign-in succeeded after each redeploy. Both ran one replica in IAD with an `ON_FAILURE` restart policy. |

**E-6 passed for the fixed-origin probe on Railway.** The owner approved the full app's ingress design and separately authorized its deployment. [Increment 1 acceptance record](increment-1-acceptance.md)

The [fixed-origin probe patch](e6-fixed-origin-probe.patch) reproduces the probe source in a fresh copy of `b2d1f4a`. The rebuilt image passed the offline origin and rate-limit smoke. Use `PROBE_PUBLIC_ORIGIN` for the probe's exact HTTPS origin and provide the probe access and signing secrets through protected runtime variables.

```sh
probe_dir=$(mktemp -d)
git archive b2d1f4a | tar -x -C "$probe_dir"
patch -d "$probe_dir" -p1 -i "$PWD/docs/experiments/e6-fixed-origin-probe.patch"
docker build --target e6-probe -t caac-e6:fixed-origin "$probe_dir"
```

## Increment 1 Railway ingress

Set `INGRESS_MODE=railway-edge` and require a canonical `PUBLIC_ORIGIN` set to the app's HTTPS URL. Require an exact match for both the request's `Host` and `Origin` on mutations. A missing or mismatched value returns `403`. Disable Fastify's `trustProxy` in this mode and reject conflicting proxy configuration at startup. Railway terminates TLS and redirects HTTP at the public edge. Keep the signed cookie flags and HSTS. Local fixture mode and hosts with explicitly trusted proxies keep their existing configuration.

Keep the current global and per-IP limits for participant and facilitator sign-ins and run triggers (120 globally and 60 per IP per minute). Key the per-IP buckets on one valid `X-Real-IP` supplied by Railway's public edge. Normalize IPv6 and IPv4-mapped IPv6 so alternate spellings use the same bucket. Reject missing, malformed, duplicate, or list-valued addresses on rate-limited routes. Use the address only as a limiter key. `Forwarded`, `X-Forwarded-*`, and the socket peer do not feed the Railway mode's origin or client-IP checks. Railway identifies `X-Real-IP` as the client address and confirms it overwrites caller values on public HTTP ingress. [Public networking specifications](https://docs.railway.com/networking/public-networking/specs-and-limits) · [Railway engineering confirmation](https://station.railway.com/questions/security-clarification-x-real-ip-and-x-115c7e09)

Use one app service and one replica in a dedicated Railway project environment. Expose it through its public HTTPS domain. Keep the environment free of other services and public TCP proxies. Railway isolates environments, but services in the same environment can bypass the edge through private networking. Railway provides no signed edge identity. Adding a service or a new ingress path would require revisiting the trust boundary. If independent verification of edge identity is required, choose a host with an authenticated ingress or documented proxy identities. The observed Railway peer allowlist already failed the live sign-in and write checks. [Railway private networking](https://docs.railway.com/networking/private-networking) · [Railway engineering confirmation](https://station.railway.com/questions/security-clarification-x-real-ip-and-x-115c7e09)

Verify the origin and address guards in HTTP API tests. Verify the limiter's global cap, independent IP buckets, normalized addresses, and rejection of invalid edge headers. For `FR-ID-01`, `NFR-SEC-03`, and `NFR-SEC-04`, rerun the existing access, run, and session tests and confirm HTTPS and browser sessions after deployment. Deployment and persistence evidence covers `NFR-DP-02` and `NFR-US-04`. The full app deployment requires its own approval after the ingress change has been implemented and verified locally.

**Local implementation verified.** The API tests exercised exact and duplicate Host and Origin values, missing and invalid edge addresses, IPv4 and IPv6 normalization, distinct client buckets, the global cap, facilitator sign-in and run admission. The production image started in Railway mode over offline loopback, rejected five invalid startup configurations and verified sign-in, guarded mutations and `/api/me`. The existing offline fixture smoke also passed, including SQLite restart persistence. The full `npm run gate` passed with 32 API cases and eight Chromium walkthrough tests. [API regression tests](../../test/api/railway-ingress.test.ts) · [Increment 1 acceptance record](increment-1-acceptance.md)
