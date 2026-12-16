# Asset Manifest — Abyssal Modular Creature Brawler

Quality Tier Scale:
- **L0**: Flat primitive placeholder (solid circle/line)
- **L1**: Basic geometric silhouette + color coding
- **L2**: Procedural layered Canvas 2D / Web Audio with secondary motion (membrane wobble, animated flagella, glow gradients, recoil flashes, layered synth envelopes) — **Phase 1 Mandatory Baseline**
- **L3**: Multi-pass shaders / procedural textures / adaptive dynamic music stems
- **L4**: Studio bespoke animation & spatial audio mixing

---

## 1. Creature Core & Modular Organs (Visuals)

| Asset ID | Category | Implementation File | Tier | Procedural Details |
| :--- | :--- | :--- | :---: | :--- |
| `CREATURE_CORE` | Organism Core | `src/render/canvasRenderer.ts` | **L2** | Soft-body harmonic wobbling outer membrane, translucent cytoplasm radial gradient, pulsing nucleus, directional twin eyes, impact flash overlay |
| `JET_FLAGELLA` | Organ Visual | `src/render/canvasRenderer.ts` | **L2** | Articulated propulsion bell + dual sine-wave animated waving flagella ribbons that accelerate and flare cyan during thrust/burst |
| `BONE_SPIKE` | Organ Visual | `src/render/canvasRenderer.ts` | **L2** | Tapered calcified ivory lance with serrated side barbs, dark socket collar, specular ridge highlight, kinetic charge flash |
| `BUMPER_SAC` | Organ Visual | `src/render/canvasRenderer.ts` | **L2** | Pressurized amber elastic bulb with internal bioluminescent pressure rings, squash-on-bounce pulse, shockwave blast ring |
| `HARPOON_TENDRIL` | Organ Visual | `src/render/canvasRenderer.ts` | **L2** | Coiled bio-winch pod with barbed teal spearhead; renders glowing tension sine-beam tether between socket and latched target |
| `RECOIL_SPITTER` | Organ Visual | `src/render/canvasRenderer.ts` | **L2** | Bulbous acid-gland barrel with glowing lime throat sac, recoil compression flash, dripping nozzle rim |
| `GRINDER_MAW` | Organ Visual | `src/render/canvasRenderer.ts` | **L2** | Counter-oscillating crimson pincer mandibles with serrated inner teeth and rapid chomp cycle on contact |
| `VOLATILE_BLISTER` | Organ Visual | `src/render/canvasRenderer.ts` | **L2** | Throbbing crimson plasma sac with unstable warning veins; visibly shrinks into regenerating translucent bud during 6s regrow timer |
| `CHITIN_PLATE` | Organ Visual | `src/render/canvasRenderer.ts` | **L2** | Layered armored crescent plates with metallic slate-blue bevels, rivet ridges, and directional deflect spark |

---

## 2. Arena, Projectiles & Effects (Visuals)

| Asset ID | Category | Implementation File | Tier | Procedural Details |
| :--- | :--- | :--- | :---: | :--- |
| `ABYSSAL_STAGE` | Arena Backdrop | `src/render/canvasRenderer.ts` | **L2** | Deep slate-teal `#071018` abyssal basin, rotating concentric caustic depth rings, subtle benthic current motes, directional compass ticks |
| `CORROSIVE_RIM` | Arena Hazard | `src/render/canvasRenderer.ts` | **L2** | Pulsing crimson-acid outer zone with animated boiling hazard boundary ring, inward warning glow, and shrink progress ring |
| `ACID_GLOB` | Projectile | `src/render/canvasRenderer.ts` | **L2** | Velocity-stretched luminescent lime droplet with bright core and trailing bubble wake |
| `HARPOON_DART` | Projectile | `src/render/canvasRenderer.ts` | **L2** | Barbed teal lance with trailing tether line back to the firing creature socket |
| `TETHER_BEAM` | Constraint FX | `src/render/canvasRenderer.ts` | **L2** | Tension-colored elastic filament that shifts from teal to hot amber under high stretch with subtle harmonic vibration |
| `LAB_VECTOR_PREVIEW` | Lab Overlay | `src/ui/CreatureLab.tsx` | **L2** | Live SVG thrust/recoil arrows, angular spin direction arc, and real-time mass/inertia breakdown |

---

## 3. Object-Pooled Particle System (`src/render/particles.ts`, Max 400)

| Particle Type | Trigger | Tier | Visual Behavior |
| :--- | :--- | :---: | :--- |
| `THRUST_PLUME` | Jet Flagella active / Space burst | **L2** | Cyan bioluminescent stream bubbles with velocity inheritance and smooth alpha/radius decay |
| `SPIKE_SPARK` | Bone Spike puncture impact | **L2** | High-velocity directional white/gold shard streaks aligned with impact normal |
| `BUMPER_RING` | Bumper Sac bounce / blast | **L2** | Expanding concentric amber shockwave ring + radial bounce droplets |
| `ACID_SPLASH` | Acid glob fire / hit | **L2** | Glowing lime droplets with viscous drag and pop-out fade |
| `GRINDER_SHRED` | Grinder Maw contact ticks | **L2** | Rapid crimson tissue/chitin sparks sprayed tangentially |
| `BLISTER_BLAST` | Volatile Blister detonation | **L2** | Dual expanding blast ring + radial plasma embers + dark smoke puffs |
| `CHITIN_DEFLECT` | Chitin Plate damage block | **L2** | Cool silver-slate metallic glancing sparks |
| `CORROSIVE_SIZZLE` | Creature outside safeRadius | **L2** | Rising crimson-magenta acid bubbles around creature perimeter |

---

## 4. Procedural Web Audio Synth (`src/audio/soundEngine.ts`)

| SFX Cue | Trigger Event | Tier | Synthesis Architecture |
| :--- | :--- | :---: | :--- |
| `COLLISION_THUD` | Heavy body impact | **L2** | Pitch-swept sine sub-thud (130 Hz -> 42 Hz) + low-passed wet membrane noise burst scaled by intensity |
| `SPIKE_HIT` | Bone Spike puncture | **L2** | Metallic triangle/sawtooth harmonic clang + crisp high-pass transient snap |
| `BUMPER_BOING` | Bumper Sac elastic bounce | **L2** | Rubberized FM pitch-bend boing (180 Hz -> 420 Hz -> 260 Hz) with resonant bandpass |
| `BUMPER_BLAST` | Spacebar repulse blast | **L2** | Deep radial air-cannon thump + sweeping resonant chime |
| `JET_BURST` | Jet Flagella Space burst | **L2** | Bandpass-filtered white noise whoosh with rising-then-falling filter cutoff |
| `SPITTER_FIRE` | Recoil Spitter launch | **L2** | Wet pressurized gloop pop (340 Hz -> 140 Hz) + short fizzy tail |
| `ACID_HIT` | Acid glob impact | **L2** | High-passed crackle noise burst + dissonant sizzle sweep |
| `HARPOON_FIRE` | Harpoon launch | **L2** | Taut mechanical snap + high-speed zip pitch ramp |
| `HARPOON_LATCH` | Tether latch | **L2** | Metallic barb lock clink + low tension hum pulse |
| `GRINDER_SHRED` | Grinder Maw shred tick | **L2** | Sawtooth buzz modulated by fast LFO + gritty noise grit |
| `BLISTER_EXPLODE` | Volatile Blister detonation | **L2** | Sub-bass 95 Hz -> 26 Hz drop + wide low-pass roar noise + high crackle |
| `CHITIN_BLOCK` | Chitin Plate armor deflect | **L2** | Hollow calcified shell knock (high-Q resonant woody/chitin filter ping) |
| `CORROSIVE_TICK` | Acid rim burn | **L2** | Subtle bubbling sizzle bandpass noise bursts |
| `CREATURE_KO` | Creature eliminated | **L2** | Deep abyssal implosion chord + descending resonant pressure wash |
