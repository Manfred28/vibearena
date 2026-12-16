# Asset Manifest — Abyssal Hunter (Freeform Physics Creature Arena)

Quality Tier Scale:
- **L0**: Flat primitive placeholder (solid circle/line)
- **L1**: Basic geometric silhouette + color coding
- **L2**: Procedural layered Canvas 2D / Web Audio with secondary motion (membrane wobble, animated flagella, glow gradients, recoil flashes, branching stalks, limb HP arcs, whip smears, blooms, scrap, edge chevrons, layered synth envelopes) — **Mandatory Baseline**
- **L3**: Multi-pass shaders / procedural textures / adaptive dynamic music stems
- **L4**: Studio bespoke animation & spatial audio mixing

---

## 1. Creature Core, Branching Anatomy & Breakable Organs (Visuals)

| Asset ID | Category | Implementation File | Tier | Procedural Details |
| :--- | :--- | :--- | :---: | :--- |
| `CREATURE_CORE` | Organism Core | `src/render/canvasRenderer.ts` | **L2** | Soft-body harmonic wobbling membrane, translucent cytoplasm gradient, pulsing nucleus, directional twin eyes, high-contrast white inner player ring + forward chevron, Supercharge cyan aura & Apex Surge golden halo |
| `BRANCH_STALKS` | Anatomy Link | `src/render/canvasRenderer.ts` | **L2** | Tapered organic muscular stalks connecting parent-to-child organs up to branch depth 3, with bioluminescent nerve filaments and severed dark-scar socket stubs when limbs shear off |
| `LIMB_HP_ARCS` | Breakable Limb UI | `src/render/canvasRenderer.ts` | **L2** | Diegetic radial arc wrapped tightly around damaged organs shifting amber -> crimson as limb integrity drops toward cascade severing |
| `JET_FLAGELLA` | Organ Visual | `src/render/canvasRenderer.ts` | **L2** | Articulated propulsion bell + dual sine-wave animated waving flagella ribbons that accelerate and flare during thrust/burst |
| `BONE_SPIKE` | Organ Visual | `src/render/canvasRenderer.ts` | **L2** | Tapered calcified ivory lance with specular ridge highlight; ignites with electric-cyan plasma aura when `SUPERHEATED_LANCE` is active |
| `BUMPER_SAC` | Organ Visual | `src/render/canvasRenderer.ts` | **L2** | Pressurized amber elastic bulb with internal bioluminescent pressure rings, squash-on-bounce pulse, thick 440ms shockwave rings |
| `HARPOON_TENDRIL` | Organ Visual | `src/render/canvasRenderer.ts` | **L2** | Coiled bio-winch pod with barbed teal spearhead; renders glowing vibrating tension tether beam to enemies OR drifting Spore Mines |
| `RECOIL_SPITTER` | Organ Visual | `src/render/canvasRenderer.ts` | **L2** | Bulbous acid-gland barrel with glowing lime throat sac and recoil compression kick |
| `GRINDER_MAW` | Organ Visual | `src/render/canvasRenderer.ts` | **L2** | Counter-oscillating crimson pincer mandibles with serrated inner teeth and rapid chomp cycle on contact |
| `VOLATILE_BLISTER` | Organ Visual | `src/render/canvasRenderer.ts` | **L2** | Throbbing crimson plasma sac with unstable warning veins; visibly shrinks into regenerating translucent bud with radial progress arc during 6s regrow |
| `CHITIN_PLATE` | Organ Visual | `src/render/canvasRenderer.ts` | **L2** | Layered armored crescent carapace with metallic slate-blue bevels, rivet ridge, and directional deflect sparks |

---

## 2. Open-Water Arena, Biomass Blooms, Edible Scrap & Camera HUD (Visuals)

| Asset ID | Category | Implementation File | Tier | Procedural Details |
| :--- | :--- | :--- | :---: | :--- |
| `OPEN_WATER_BASIN` | Arena Backdrop | `src/render/canvasRenderer.ts` | **L2** | Deep `#060e16` 2300px open-water basin with concentric caustic rings, depth gridlines, and multi-layer screen-space parallax abyssal dust motes that make velocity palpable |
| `ABYSSAL_CURRENT_RIM` | Soft Boundary | `src/render/canvasRenderer.ts` | **L2** | Animated flowing teal current arcs & inward chevrons outside `r = 1040` signaling soft inward water currents (no lethal lava rim) |
| `REEF_ROCK` | Arena Cover | `src/render/canvasRenderer.ts` | **L2** | Faceted deep-slate basalt cover formations (`e = 0.7`) with mineral ridge highlights, barnacle accents, and impact dust rings |
| `SPORE_MINE` | Arena Toy | `src/render/canvasRenderer.ts` | **L2** | Drifting spiky amber-orange explosive hazard pod with 8 radial trigger studs, pulsing plasma core, and 10s translucent respawn arc |
| `BIOMASS_BLOOM` | Active Objective | `src/render/canvasRenderer.ts` | **L2** | Rotating bioluminescent teal-gold lotus bloom (`+45 HP`, limb regrow, 5s Supercharge) with orbiting spores; evolves into giant radiant **Golden Apex Bloom** at 40s (`+60 HP`, 10s Apex Surge) |
| `EDIBLE_SCRAP` | Pickup Entity | `src/render/canvasRenderer.ts` | **L2** | Tumbling bioluminescent severed organ chunk with soft cyan heal halo and lifetime fade pulse (`+18 HP` + regrows 1 severed limb) |
| `AIM_RETICLE_SIGHTLINE` | Mouse-Aim HUD | `src/render/canvasRenderer.ts` | **L2** | Crisp world-space segmented crosshair reticle with faint dashed heading sightline from the player core |
| `EDGE_CHEVRONS` | Follow-Cam HUD | `src/render/canvasRenderer.ts` | **L2** | Off-screen directional edge chevrons with distance readouts tracking off-screen living rivals (enemy color) and active Biomass/Apex Blooms (cyan/gold) |
| `SYNERGY_ARC_LIVE` | Synergy Visual | `src/render/canvasRenderer.ts` | **L2** | Pulsing color-coded energy arcs connecting parent–child or proximity-adjacent (`<= rA + rB + 12px`) synergistic organs in combat and the Lab |
| `BOMB_GLOB` / `SIEGE_SLUG` | Synergy Shots | `src/render/canvasRenderer.ts` | **L2** | Blazing orange-yellow `BOMB_LOBBER` orb with dual-ring explosion and heavy piercing lime-steel `SIEGE_MORTAR` spearhead |
| `GRAVITY_VORTEX` / `MITOSIS_CLONE` | Mutation Visuals | `src/render/canvasRenderer.ts` | **L2** | Rotating dashed violet `GRAVITY_STOMACH` pull aura and translucent mini-clone carrying the frontmost intact organ |
| `FREEFORM_LAB_CANVAS` | Lab Overlay | `src/ui/CreatureLab.tsx` | **L2** | Interactive SVG blueprint with magnetic surface-snap ghost silhouette, green/red validity rings, live proximity-synergy gold preview arcs, Mirror X symmetry axis, and force/spin arrows |

---

## 3. Object-Pooled Particle, Whip-Smear & Callout System (`src/render/particles.ts`, Max 450)

| Particle Type | Trigger | Tier | Visual Behavior |
| :--- | :--- | :---: | :--- |
| `WHIP_ARC_SMEAR` | Organ tip speed `> 260 px/s` | **L2** | Tapered glowing bioluminescent ribbon trail behind fast-whipped spikes, bumpers, and limbs during mouse-flick swings |
| `LIMB_SEVER_BURST` | Organ HP reaches 0 | **L2** | Radial organic debris spray + crimson-amber shockwave ring + `SEVERED!` callout |
| `LIMB_REGROW_BURST` | Scrap or Bloom regrow | **L2** | Rising emerald-cyan spiral sparks + regenerative pulse ring + `REGROWN!` callout |
| `BLOOM_BURST` | Bloom spawn / consume | **L2** | Expansive teal or golden lotus wave ring + celebratory upward motes (`SUPERCHARGE!` / `APEX SURGE!`) |
| `THRUST_PLUME` | Jet Flagella active / burst | **L2** | Color-matched bioluminescent stream bubbles with velocity inheritance |
| `SUPERHEATED_TRAIL` | Superheated Lance active | **L2** | Blazing electric-cyan and white plasma sparks trailing off ignited spike tips |
| `SHOCKWAVE_RING` | Bumper / Slingshot / Blister / Mine / Bomb | **L2** | Thick dual-layer 360–480ms expanding shockwave rings + radial plasma embers |
| `FLOATING_CALLOUTS` | Big hits, Severs, Regrows, Synergies | **L2** | Toggleable outlined combat callouts (`SEVERED!`, `REGROWN!`, `MEGA LAUNCH!`, `BOMB LOB!`, `WHIP BLAST!`, `APEX SURGE!`, `BLOCKED`) |

---

## 4. Procedural Web Audio Synth (`src/audio/soundEngine.ts`)

| SFX Cue | Trigger Event | Tier | Synthesis Architecture |
| :--- | :--- | :---: | :--- |
| `LIMB_SEVER` | Limb breaks off | **L2** | Crisp cartilaginous snap (bandpass crack) + descending sub-thud tear |
| `LIMB_REGROW` | Limb regenerates | **L2** | Warm ascending harmonic arpeggio shimmer (triangle + sine swell) |
| `SCRAP_EAT` | Edible Scrap pickup | **L2** | Organic gulp pop + gentle upward pitch chime |
| `BLOOM_SPAWN` / `BLOOM_CONSUME` | Biomass / Apex Bloom | **L2** | Resonant underwater crystal bell chime (spawn) and lush dual-octave surge chord (consume) |
| `REEF_BOUNCE` | Reef Rock collision | **L2** | Deep muted stone-thump sine drop + filtered pebble scrape |
| `COLLISION_THUD` | Heavy body impact | **L2** | Pitch-swept sine sub-thud (130 Hz -> 42 Hz) scaled by closing speed |
| `SPIKE_HIT` / `SUPERHEATED_HIT` | Spike / Plasma puncture | **L2** | Dual metallic triangle clang + high-pass plasma sizzle layer when superheated |
| `BUMPER_BOING` / `BUMPER_BLAST` / `SLINGSHOT_BLAST` | Elastic bumper / whip blast | **L2** | Rubberized pitch-bend boing + deep air-cannon thump |
| `JET_BURST` | Jet Flagella burst / Pinball reset | **L2** | Bandpass-filtered noise whoosh with sweeping cutoff |
| `SPITTER_FIRE` / `ACID_HIT` / `SIEGE_HIT` | Spitter / Acid / Siege shots | **L2** | Pressurized gloop pop + high-pass sizzle burst |
| `HARPOON_FIRE` / `HARPOON_LATCH` | Harpoon launch / latch | **L2** | Sawtooth zip ramp + crisp dual-tone square barb clink |
| `GRINDER_SHRED` | Grinder Maw / Meat Hook | **L2** | Gritty sawtooth buzz pulse |
| `BLISTER_EXPLODE` / `MINE_EXPLODE` / `BOMB_EXPLODE` / `REACTIVE_BLAST` | Explosive detonations | **L2** | Sub-bass 105 Hz -> 28 Hz drop + low-pass roar noise tail |
| `CHAIN_TRIGGER` / `GRAVITY_PULL` / `MITOSIS_SPAWN` / `VAMPIRISM_HEAL` | Rule-Bender mutation triggers | **L2** | Distinct chime/pop/sub-pulse procedural feedback cues |
| `CHITIN_BLOCK` / `CREATURE_KO` | Armor deflect, KO | **L2** | Hollow calcified knock and deep 3-voice abyssal KO chord |
