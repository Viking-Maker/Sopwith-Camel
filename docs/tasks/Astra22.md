# Astra22 — File yard damage and enemy repairs atomically

Codex · Proposed · `astra22-yard-recovery` → `develop`

**Prerequisites** · Astra21, depot approval · [Target recovery](../TARGET_RECOVERY.md) · [Sequence and decisions](../NEXT_20.md)

## Acceptance checks

- [ ] Behind a development flag, use fixture hits to implement the reviewed target transition alongside the sector turn. Replay examples A–E and test repair plus fresh hits on the same turn.
- [ ] Read legacy slots without writes. Upgrade on successful filing only. Test stale revisions, duplicate IDs, storage failure, retry and reload.
- [ ] Expose typed read-only current and historical views. Prove a shipment cannot improve both strip and yard.

## Handoff

Follow the [PR checklist](../NEXT_20.md#opening-an-assignment). Record checks, preview steps, evidence and remaining risks here when implemented.
