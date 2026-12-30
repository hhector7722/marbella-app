# Direct native v4 — staged, not enabled
4 December 2026. Runtime candidate only. No change to active scheduled agent, no BDP database writes, no capability advertisement.

Confirmed evidence from the installed Handy APK:
- ExpandableComandaLineasAdapter.lambda$getChildView$15 calls command 40 with the native line ID, then ComandaActivity opens ComentariosActivity.
- ComentariosActivity reads selected-line context with 51, reads comment rows with 52, sends comment selection via 56 (0 requests free text), accepts with 55, backs out with 54.
- DialogMsgBoxResultadoCadena returns a text response prefixed with byte 1 and terminated with LF. RequestObject adds the response token; the precise live prompt and acknowledgement framing are not yet captured.
- Existing direct wire code supports the two-option portion dialogue (47); the half-bikini capture and SQL reconciliation were validated earlier.
- Direct cancellation code already reads protocol line IDs from command 22. These IDs must not be confused with SQL line IDs.

native-plan.cjs expands each pending native group into units, validates the live catalog and amount, puts general notes once per verified print destination, requires independent readback of all line IDs and per-unit notes before accepting, and verifies the final SQL delta using the existing native reconciler. It never writes SQL. It will refuse a merged line unless the existing per-unit notes are exactly equivalent. It will leave a journal for reconciliation on ambiguous writes, rather than retry. No transport is installed by this stage.

Offline test suite: node --test native-plan.test.cjs (simulated transport).
Remaining: implement and capture the real comment wire response, verify protocol identity and note readback on an explicitly isolated test table, exercise one and two identical units with different comments plus an existing line, verify printer output and audit/cancel the test. Supplements and packs need their own validated direct protocol. Do not advertise direct-native-v2 or a new broad capability before these checks. Existing direct agent must remain unchanged.
Live check 2026-12-04 23:57 Europe/Madrid: scheduled agent running, no execution journal, queue empty, BDP port 50000 not listening (ECONNREFUSED); therefore no real order test attempted.