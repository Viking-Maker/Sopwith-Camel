# Astra20 — Design persistent target damage and rebuilding

Astra planning track · Extend the design in docs/SECTOR_CONTROL.md and docs/CAMPAIGN.md. Coordinate with AG17 #97, AG18 #102 and the DS23–25 presentation work. This is a design review only.

[Design proposal and acceptance matrix](../TARGET_RECOVERY.md) · Awaiting review.

## Design deliverables

- [x] Propose one supply depot with a stable world ID. Walk through a strike, a later sortie over the damaged site, enemy resupply, partial rebuilding and an interrupted delivery. Identify which events exist today and which require later implementation.
- [x] Specify deterministic damage and recovery transitions, bounds and timing. Distinguish a mission outcome from proof of damage to a particular target. Explain how this interacts with sector supply stages without counting the same benefit twice.
- [x] Sketch backward-compatible records for v1–v3 campaigns, atomic filing by mission ID, stale and duplicate submissions, rollback and reload. Define read-only inputs for scenery, briefing, report and newspaper. Include a test matrix for two pilots, early filing and skipped missions.
- [x] Outline a small first implementation and later extensions. Leave chapter length, campaign endings, historical events, promotion rules and loss of the home field open for owner decisions. No runtime, schema or balance changes in this draft.
