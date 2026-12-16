# Asset Manifest — Abyssal Modular Creature Brawler

Quality Tier Scale:
- **L0**: Flat primitive placeholder (solid circle/line)
- **L1**: Basic geometric silhouette + color coding
- **L2**: Procedural layered Canvas 2D / Web Audio with secondary motion (membrane wobble, animated flagella, glow gradients, recoil flashes, synergy arcs, arena toys, callouts, layered synth envelopes) — **Mandatory Baseline**
- **L3**: Multi-pass shaders / procedural textures / adaptive dynamic music stems
- **L4**: Studio bespoke animation & spatial audio mixing

---

## 1. Creature Core & Modular Organs (Visuals)

| Asset ID | Category | Implementation File | Tier | Procedural Details |
| :--- | :--- | :--- | :---: | :--- |
| `CREATURE_CORE` | Organism Core | `src/render/canvasRenderer.ts` | **L2** | Soft-body harmonic wobbling membrane, translucent cytoplasm gradient, pulsing nucleus, directional twin eyes, exclusive high-contrast white inner player ring + forward chevron |
| `JET_FLAGELLA` | Organ Visual | `src/render/canvasRenderer.ts` | **L2** | Articulated propulsion bell + dual sine-wave animated waving flagella ribbons that accelerate and flare during thrust/burst |
| `BONE_SPIKE` | Organ Visual | `src/render/canvasRenderer.ts` | **L2** | Tapered calcified ivory lance with specular ridge highlight; ignites with electric-cyan plasma aura when `SUPERHEATED_LANCE` is active |
| `BUMPER_SAC` | Organ Visual | `src/render/canvasRenderer.ts` | **L2** | Pressurized amber elastic bulb with internal bioluminescent pressure rings, squash-on-bounce pulse, thick 440ms shockwave rings |
| `HARPOON_TENDRIL` | Organ Visual | `src/render/canvasRenderer.ts` | **L2** | Coiled bio-winch pod with barbed teal spearhead; renders glowing vibrating tension tether beam to enemies OR drifting Spore Mines |
| `RECOIL_SPITTER` | Organ Visual | `src/render/canvasRenderer.ts` | **L2** | Bulbous acid-gland barrel with glowing lime throat sac and recoil compression kick |
| `GRINDER_MAW` | Organ Visual | `src/render/canvasRenderer.ts` | **L2** | Counter-oscillating crimson pincer mandibles with serrated inner teeth and rapid chomp cycle on contact |
| `VOLATILE_BLISTER` | Organ Visual | `src/render/canvasRenderer.ts` | **L2** | Throbbing crimson plasma sac with unstable warning veins; visibly shrinks into regenerating translucent bud with radial progress arc during 6s regrow |
| `CHITIN_PLATE` | Organ Visual | `src/render/canvasRenderer.ts` | **L2** | Layered armored crescent carapace with metallic slate-blue bevels, rivet ridge, and directional deflect sparks |

---

## 2. Arena Toys, Synergy Links, Mutations & Projectiles (Visuals)

| Asset ID | Category | Implementation File | Tier | Procedural Details |
| :--- | :--- | :--- | :---: | :--- |
| `ABYSSAL_STAGE` | Arena Backdrop | `src/render/canvasRenderer.ts` | **L2** | Deep slate-teal `#071018` abyssal basin, rotating concentric caustic depth rings, ambient benthic motes, pulsing crimson corrosive rim |
| `SPORE_MINE` | Arena Toy | `src/render/canvasRenderer.ts` | **L2** | Drifting spiky amber-orange explosive hazard pod with 8 radial trigger studs, pulsing plasma core, and 8s translucent respawn arc |
| `CORAL_PILLAR` | Arena Toy | `src/render/canvasRenderer.ts` | **L2** | Static high-restitution (`e=1.25`) scalloped magenta anemone bumper post with ambient glow and impact squash-flash |
| `SYNERGY_ARC_LIVE` | Synergy Visual | `src/render/canvasRenderer.ts` | **L2** | Pulsing color-coded energy arcs connecting adjacent synergistic organs on active creatures in combat and on the Creature Lab blueprint |
| `BOMB_GLOB` | Synergy Shot | `src/render/canvasRenderer.ts` | **L2** | Blazing orange-yellow pulsing `BOMB_LOBBER` orb with radial warning halo and dual-ring 480ms explosion |
| `SIEGE_SLUG` | Synergy Shot | `src/render/canvasRenderer.ts` | **L2** | Heavy piercing lime-steel `SIEGE_MORTAR` spearhead projectile |
| `GRAVITY_VORTEX` | Mutation Visual | `src/render/canvasRenderer.ts` | **L2** | Rotating dashed violet `GRAVITY_STOMACH` pull aura + inward-collapsing suction rings during Boost |
| `MITOSIS_CLONE` | Mutation Visual | `src/render/canvasRenderer.ts` | **L2** | Scaled fast mini-clone carrying front organ with translucent dashed membrane outline |
| `LAB_SYNERGY_PREVIEW` | Lab Overlay | `src/ui/CreatureLab.tsx` | **L2** | Live SVG glowing synergy arcs with midpoint badges, drag/hover "Would Synergize!" gold rings, and live thrust/recoil/spin force arrows |

---

## 3. Object-Pooled Particle & Callout System (`src/render/particles.ts`, Max 400)

| Particle Type | Trigger | Tier | Visual Behavior |
| :--- | :--- | :---: | :--- |
| `THRUST_PLUME` | Jet Flagella active / Space burst | **L2** | Color-matched bioluminescent stream bubbles with velocity inheritance |
| `SUPERHEATED_TRAIL` | Superheated Lance active | **L2** | Blazing electric-cyan and white plasma sparks trailing off the ignited spike tip |
| `SPIKE_SPARK` | Bone Spike / Serrated Ripper | **L2** | High-velocity directional shard streaks aligned with impact |
| `SHOCKWAVE_RING` | Bumper / Slingshot / Blister / Mine / Bomb | **L2** | Thick, dual-layer 360–480ms expanding shockwave rings + radial plasma embers |
| `INWARD_SWIRL` | Gravity Stomach boost | **L2** | Contracting dashed violet suction rings pulling mines and foes inward |
| `CORAL_BOUNCE` | Coral Pillar collision / ricochet | **L2** | Bright reef-magenta expanding ring + bounce sparks |
| `FLOATING_CALLOUTS` | Big hits, Mega Launches, Synergies | **L2** | Toggleable outlined floating combat text (`-34`, `MEGA LAUNCH!`, `BOMB LOB!`, `WHIP BLAST!`, `BLOCKED`, `CHAIN!`, `BOOM!`) |

---

## 4. Procedural Web Audio Synth (`src/audio/soundEngine.ts`)

| SFX Cue | Trigger Event | Tier | Synthesis Architecture |
| :--- | :--- | :---: | :--- |
| `COLLISION_THUD` | Heavy body impact | **L2** | Pitch-swept sine sub-thud (130 Hz -> 42 Hz) scaled by closing speed |
| `SPIKE_HIT` / `SUPERHEATED_HIT` | Spike / Plasma puncture | **L2** | Dual metallic triangle clang + high-pass plasma sizzle layer when superheated |
| `BUMPER_BOING` / `CORAL_BOUNCE` | Elastic bumper / coral bounce | **L2** | Rubberized pitch-bend boing (185 Hz -> 430 Hz -> 240 Hz) |
| `BUMPER_BLAST` / `SLINGSHOT_BLAST` | Radial / Whip shockwave | **L2** | Layered rubber boing + deep 160 Hz -> 52 Hz air-cannon thump |
| `JET_BURST` | Jet Flagella burst / Pinball reset | **L2** | Bandpass-filtered noise whoosh with sweeping cutoff |
| `SPITTER_FIRE` / `ACID_HIT` / `SIEGE_HIT` | Spitter / Acid / Siege shots | **L2** | Pressurized gloop pop + high-pass sizzle burst |
| `HARPOON_FIRE` / `HARPOON_LATCH` | Harpoon launch / enemy or mine latch | **L2** | Sawtooth zip ramp + crisp dual-tone square barb clink |
| `GRINDER_SHRED` | Grinder Maw / Meat Hook | **L2** | Gritty sawtooth buzz pulse |
| `BLISTER_EXPLODE` / `MINE_EXPLODE` / `BOMB_EXPLODE` / `REACTIVE_BLAST` | Explosive detonations | **L2** | Sub-bass 105 Hz -> 28 Hz drop + low-pass roar noise tail |
| `CHAIN_TRIGGER` / `GRAVITY_PULL` / `MITOSIS_SPAWN` / `VAMPIRISM_HEAL` | Rule-Bender mutation triggers | **L2** | Distinct chime/pop/sub-pulse procedural feedback cues |
| `CHITIN_BLOCK` / `CORROSIVE_TICK` / `CREATURE_KO` | Armor deflect, acid burn, KO | **L2** | Hollow calcified knock, bubbling sizzle, and deep 3-voice abyssal KO chord |
