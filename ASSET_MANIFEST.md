# Asset Manifest (Phase 1 Quality Ledger)

Every rendered unit silhouette, projectile, hazard zone, tether, visual cue, and HUD overlay in Phase 1 is tracked here against the **L0–L4 Asset Quality Rubric**.
All Phase 1 assets meet **L1 (Functional Readable)** or **L2 (Cohesive Procedural)** without requiring debug overlays or text labels.

| Asset ID | Category | Current Tier | Target P1 Tier | Visual Specification & Sub-1s Readability Tell |
| :--- | :--- | :---: | :---: | :--- |
| `unit_vanguard` | Chassis | **L2** | L1 | Heavy armored circle (`r=20`) with thick curved 120° front Tower Shield arc, bevel rim, directional shoulder notch, melee lunge offset, and white/gold block flash when mitigating projectiles. |
| `unit_skirmisher` | Chassis | **L2** | L1 | Twin sleek directional chevrons (`r=12.5`) per squad slot with tapered velocity trails and crisp forward speed-burst streak during Swift Step. |
| `unit_arcanist` | Chassis | **L2** | L1 | Robed circular base (`r=14.5`) housing a luminous rotated inner diamond core that brightens on bolt release and subtle directional focus pointer. |
| `unit_swarmling` | Minion | **L1** | L1 | Compact faceted dart-triangle (`r=8.5`) tinted to parent warband hue with dark outline so minions stay visually subordinate to base chassis. |
| `proj_arcane_bolt` | Projectile | **L2** | L1 | High-contrast tapered lance core with short motion wake tinted by warband color and bright white center tip for instant trajectory reading. |
| `fx_shockwave` | Rune Effect | **L2** | L1 | Rapidly expanding crisp concentric ring with 8 radial impulse ticks fading smoothly over lifetime. |
| `fx_miasma_pool` | Rune Effect | **L2** | L1 | Translucent faction-tinted hazard circle with rotating dashed perimeter, periodic pulse telegraph ring, and smooth fade-out in final 0.5s. |
| `fx_siphon_tether` | Rune Effect | **L2** | L1 | Animated dashed elastic beam linking caster and target with pulsing midpoint siphon diamond and brief burst beam on `ON_DEATH` drain. |
| `fx_ward_pulse` | Rune Effect | **L2** | L1 | Expanding ward wave ring at cast plus persistent luminous outer halo ring and shield arc gauge around every shielded ally. |
| `fx_spawn_minions` | Rune Effect | **L1** | L1 | Brief summoning ring burst around caster at minion spawn coordinates. |
| `ui_unit_bars` | Unit State | **L1** | L1 | Compact overhead HP bar (only shown when damaged or shielded to cut clutter) with cyan-white flat shield overlay bar directly above HP. |
| `arena_battleground` | Arena | **L2** | L1 | Deep slate tactical stone circle (`R=600`), subtle radial range rings, wedge sector markers, perimeter steering boundary ring, and shrinking Sudden Death crimson miasma overlay outside `safeZoneRadius`. |
| `debug_overlay` | Debug Tool | **L1** | L1 | Toggleable off-by-default targeting vectors, engagement rings, and collision radius wireframes for verifying L1 readability with debug disabled. |
