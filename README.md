# Router Console

A self-contained, offline-first admin UI for the `uk-home` Adtran 854-v6 router's own JUCI API (ubus over a WebSocket, the same protocol the router's stock web UI uses). Built because the stock UI hides config (e.g. disabled firewall rules marked `juci_hide`) and doesn't expose everything the router's `uci` config actually supports.

Not a Kubernetes manifest and not deployed anywhere — it's a local tool you run with a plain static file server and point at the router directly.

## Running it

```bash
cd network/uk-home/router
python3 -m http.server 8788 --bind 127.0.0.1
```

Then open `http://127.0.0.1:8788/` and log in with the router's own admin credentials (address `192.168.1.1`, port `80`, protocol `HTTP / WS` avoids a self-signed-certificate prompt; `443`/`HTTPS/WSS` also works once the certificate is trusted in that browser).

## Breakdown of Files

| File | Description |
| :--- | :--- |
| [index.html](index.html) | Page shell: login screen, dashboard layout (sidebar nav + card content area), confirm-dialog markup, toast container. Pulls in [Pico CSS](https://picocss.com/) from a CDN as the base style layer. |
| [crypto.js](crypto.js) | Self-contained MD5 + Unix `$1$` MD5-crypt implementation, used for the router's challenge-response login. Verified byte-for-byte against the router's own `$rpc.$response()` output for several password/salt pairs before being trusted. |
| [rpc.js](rpc.js) | `RouterRPC`: a minimal ubus-over-WebSocket JSON-RPC client (reverse-engineered from the router's own `01-juci.js`), including a 20s keepalive ping — without it the router drops an idle WebSocket in about a minute and every subsequent call fails with "not connected". |
| [schema.js](schema.js) | Reverse-engineered argument schemas for ubus calls used by the Advanced tab's raw API browser, plus the list of object/method name patterns that get the type-to-confirm danger guard. |
| [pages.js](pages.js) | Declarative page/section definitions -- which UCI config/section each form is bound to, and its field list. Field names and current values were pulled live from the router's `/uci get` responses, not guessed, except where noted (no live example existed for that section yet). |
| [app.js](app.js) | The rendering engine: turns `pages.js` definitions into forms/tables, the login flow (including session-token caching in `localStorage` so a page reload doesn't require logging in again), the persistent "unapplied changes" reload banner, and the Advanced tab's generic ubus browser. |

## Design Decisions

- **No build step.** Plain `<script src>` tags, no bundler, no framework beyond a CDN stylesheet. Keeps "clone the repo and run a static file server" as the entire setup.
- **Session token caching, not password caching.** Only the router's own short-lived, server-revocable `sid` is cached in `localStorage`; the password is never stored. The browser's own password manager can offer to remember the password field instead, which is a safer place for that than anything built here.
- **`uci commit` does not mean "live".** Saving a config change only writes it to disk -- it does not make the already-running `firewall`/`dnsmasq`/`odhcpd`/`network` daemons pick it up. Rather than auto-reload silently (risking an unexpected disruption), a persistent corner banner appears after any change that needs one and only reloads when you click it. **Known open bug:** some writes (e.g. a firewall forwarding rule) have been observed to not actually take effect even after a reload -- see the note below.
- **Anonymous UCI sections addressed by type, not by name.** Several router config sections have an opaque auto-generated name (`cfg018054` etc.) rather than a stable one. Cards for those look the section up by its `.type` (`kind: "fixedByType"` in `pages.js`) instead of hardcoding the name, which could silently change across a firmware update or factory reset.
- **Every firewall rule is shown, including ones the stock UI hides.** The vendor UI filters rows flagged `juci_hide`; this tool doesn't apply that filter.

## Known Issue (unresolved)

Adding a firewall **forwarding** rule (e.g. `lan` -> `tailscale`) has been observed to not persist/take effect, even though the UI reports success. Leading theories, untested:
1. The destination zone (`tailscale`) may not exist in the firewall config at the time of the write -- UCI doesn't validate that a referenced zone name exists, so the write can "succeed" while being meaningless, and a reload may silently drop a rule that references a non-existent zone.
2. `ucAdd()` in `app.js` only validates success via a `{ret, output}` response shape (copied from a different, VLAN-specific RPC call) -- the generic `/uci add` ubus call likely has a different response shape, so a genuine failure there may not be caught, and "Added" could show even when the write failed.

Needs investigation: confirm live whether the `forwarding` section actually exists in `firewall` config after adding it (Advanced tab: object `/uci`, method `get`, args `{"config":"firewall"}`), and separately fix `ucAdd`'s success-validation to match the real `/uci add` response shape rather than assuming the VLAN-specific one.

## Dependencies

- The router's own JUCI/ubus WebSocket API (`/websocket/` on port 80 or 443).
- Nothing else -- no cluster services, no SOPS secrets, no Flux reconciliation. This directory is not referenced by any Kubernetes manifest.
