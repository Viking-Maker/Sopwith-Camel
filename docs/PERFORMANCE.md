# Performance targets

These are starting budgets for measurements, not compatibility claims.

| Preset | Internal height | FPS goal | Render budget | Visual treatment |
| --- | ---: | ---: | ---: | --- |
| Low | 540p | 30 | 33.3 ms | Simple clouds, reduced particles and terrain, basic shadows |
| Medium | 720p | 60 | 16.7 ms | Layered clouds, modest effects and limited shadows |
| High | 1080p | 60 | 16.7 ms | Detailed terrain, dynamic shadows and reflections |
| Ultra | 1440p | 60 | 16.7 ms | Enhanced range, lighting and effects |

Detect capabilities and benchmark before selecting a preset. Preserve aspect ratio. Offer overrides and dynamic resolution with hysteresis. Pool transient effects, instance repeated props, simplify distant models and cap expensive audio voices. Keep flight, enemy awareness, damage and mission rules invariant.

Use the [required devices](TESTING.md#physical-device-matrix) to set budgets and choose default presets. Performance on other hardware does not block a release.

## Measurement

Warm up, then repeat the same camera route with the same seed. Log frame-time median and 95th percentile, stalls, resolution, draw calls, triangles and context loss. Compare a quiet field with a busy dogfight. Repeat after longer play to observe throttling. Report memory only when measurable. A simple Phase 0 scene establishes a baseline, not the capacity of the final game.
