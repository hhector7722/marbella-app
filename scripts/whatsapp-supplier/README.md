# Supplier orders over WhatsApp (default off)

This sender is separate from the assistant and the private self-test. A user must
review the persisted order and confirm in Marbella App. The queue checks the
owner, supplier channel, current approved number, and exact order fingerprint.
It will not send arbitrary attachments from the browser, open WhatsApp or use
the clipboard. A successful provider acknowledgement completes the order; a
timeout or uncertain outcome is never automatically resent.

## Deployment prerequisites

- Confirm the business WhatsApp account and the exact per-supplier WhatsApp
  destinations independently, including which contacts are approved for orders.
  Ametller and the Santa Teresa web channel are not enabled by this transport.
- Apply the WhatsApp queue migration. Configure server-only
  `WHATSAPP_ORDER_DISPATCH_RECIPIENTS` as JSON object of approved supplier ID
  strings to E.164 destinations. Mirror this exact list in a separate local 0600
  JSON file, passed to Go as `MARBELLA_ORDER_SUPPLIER_ALLOWLIST_FILE`.
  Never commit real numbers or keys.
- Stage the Go file with the existing Whatsmeow module; start
  `serveSupplierOrders(client)` only when
  `MARBELLA_ORDER_SUPPLIER_DISPATCH=1`. Its Unix socket is 0600 and the
  once-only ledger must be durable. Do not delete the ledger on uncertain sends.
- Pair a separate Ed25519 key: Vercel
  `WHATSAPP_ORDER_DISPATCH_AGENT_PUBLIC_KEY` and worker
  `WHATSAPP_ORDER_DISPATCH_AGENT_PRIVATE_KEY_FILE` (absolute 0600 file).
  Worker requires Node and pinned app `@napi-rs/canvas`.
- No inbound port or tunnel is needed. The mini-PC uses a single outbound
  Supabase Realtime connection. Set its
  `WHATSAPP_ORDER_DISPATCH_REALTIME_URL` and
  `WHATSAPP_ORDER_DISPATCH_REALTIME_KEY` to the project URL and publishable or
  anon key, never the service-role key. Use the same cryptographically random
  `WHATSAPP_ORDER_DISPATCH_WAKE_TOPIC` (`marbella-wa-wake-` plus 32 hex
  characters) and >=32-byte `WHATSAPP_ORDER_DISPATCH_WAKE_SECRET` on worker and
  Vercel. The opaque topic carries only signed nonces/timestamps; it never
  exposes the job or its recipient. Invalid and repeated signals are ignored.
  Node 22+ is recommended; on Node 20.19 verify with `--experimental-websocket`.
  No idle Vercel polling or recurring cron calls.
- Signatures have separate domains, timestamps and nonces. Vercel claim/finish
  remain service-only; signed wake cannot send or set recipient independently.
- Before enabling, verify a no-vendor end-to-end run through the outbound wake,
  signed claim/finish, pinned routing and worker render against a mock bridge,
  plus the independent private WhatsApp trial for a real connection check.
  Do not point the mock environment at live suppliers. Only after explicit
  activation approval enable `WHATSAPP_ORDER_DISPATCH_ENABLED=1` on Vercel and
  `WHATSAPP_ORDER_DISPATCH_WORKER_ENABLED=1` locally.
- If an order shows uncertain, check the chat and queue before acting. An
  expired unclaimed or failed request was not sent by this transport. To avoid
  duplicates, the UI never automatically requeues that order.
