# Asset Manifest — Abyssal Hunter (Freeform Physics Creature Arena)

Quality Tier Scale:
- **L0**: Flat primitive placeholder (solid circle/line)
- **L1**: Basic geometric silhouette + color coding
- **L2**: Procedural layered Canvas 2D / Web Audio with secondary motion (membrane wobble, animated flagella, glow gradients, recoil flashes, branching stalks, limb HP arcs, whip smears, blooms, scrap, edge chevrons, layered synth envelopes) — **Mandatory Baseline**
- **L3**: Multi-pass shaders / procedural textures / adaptive dynamic music stems
- **L4**: Studio bespoke animation & spatial audio mixing

---

## 1. Core Body-Plans & Living-Organism Anatomy (Visuals)

| Asset ID | Size / Depth | Implementation File | Tier | Seam Collar | 4-State Coverage (`Idle` / `Active-Ready` / `Damaged <45%` / `Severed`) | Procedural Details |
| :--- | :---: | :--- | :---: | :---: | :--- | :--- |
| `CORE_DART` | Core (`r: 23`) | `src/render/canvasRenderer.ts` | **L2** | N/A (Root) | Idle fin wave / Speed boost aura / Core damage flash / KO burst | Sleek tapered lateral hydro-fins, agile narrow soft-body membrane, directional twin eyes, white inner player ring |
| `CORE_DRIFTER` | Core (`r: 30`) | `src/render/canvasRenderer.ts` | **L2** | N/A (Root) | Idle membrane wobble / Supercharge & Apex aura / Damage flash / KO burst | Balanced harmonic-wobble cytoplasm membrane, pulsing nucleus, forward orientation chevron |
| `CORE_LEVIATHAN` | Core (`r: 39`) | `src/render/canvasRenderer.ts` | **L2** | N/A (Root) | Idle heavy swell / Armored pulse / Damage flash / KO burst | Broad armored dorsal carapace plates, massive translucent core volume, heavy crest ridge |
| `ROOT_COLLAR_SEAMS` | Depth 1–3 | `src/render/canvasRenderer.ts` | **L2** | **Yes** | Idle flex / Nerve conduit glow / Fracture strain / Severed scar stub | Smooth Bezier-tapered tendon/membrane collar blending parent core/tissue color into child organ accent color + bioluminescent nerve filament |
| `CALCIFIED_SPINE` | **S** (`r: 10`, D1–3) | `src/render/canvasRenderer.ts` | **L2** | **Yes** (Tapered bone-tendon collar) | **4/4 L2**: Idle subtle vertebra sheen / Active glowing 1-hop Neural Conduit core / Damaged jagged bone fractures + flicker / Severed pulsing scar stub on parent | Articulated ivory vertebra bone segment with central cyan-gold neural relay node that bridges 1-hop synergies across attached organs |
| `JET_FLAGELLA` | **S** (`r: 10.5`, D1–3) | `src/render/canvasRenderer.ts` | **L2** | **Yes** (Muscular root collar) | **4/4 L2**: Idle dual waving flagella / Active dimmed cooldown fill + radial recharge arc + ready pulse / Damaged dark cracks + red-orange flicker / Severed scar stub | Articulated propulsion bell + dual sine-wave animated waving flagella ribbons that accelerate and flare during thrust/burst |
| `BONE_SPIKE` | **S** (`r: 11`, D1–3) | `src/render/canvasRenderer.ts` | **L2** | **Yes** (Ossified root collar) | **4/4 L2**: Idle calcified gleam / Active whip-smear & Superheated plasma aura / Damaged jagged ivory fractures + flicker / Severed scar stub | Tapered calcified ivory lance with specular ridge highlight (`1.35×` Organ HP damage on high-speed whip hits); electric-cyan plasma aura on `SUPERHEATED_LANCE` |
| `VOLATILE_BLISTER` | **M** (`r: 13`, D1–2) | `src/render/canvasRenderer.ts` | **L2** | **Yes** (Vascular root collar) | **4/4 L2**: Idle throbbing plasma pulse / Active shrunk regrowing bud + radial recharge arc + ready pulse / Damaged fractured sac + crimson flicker / Severed scar stub | Throbbing crimson plasma sac with unstable warning veins; visibly shrinks into regenerating translucent bud during 6s regrow |
| `RECOIL_SPITTER` | **M** (`r: 13.5`, D1–2) | `src/render/canvasRenderer.ts` | **L2** | **Yes** (Glandular root collar) | **4/4 L2**: Idle throat sac breathe / Active dimmed cooldown fill + radial recharge arc + recoil kick + ready pulse / Damaged dark fractures + flicker / Severed scar stub | Bulbous acid-gland barrel with glowing lime throat sac and recoil compression kick |
| `HARPOON_TENDRIL` | **M** (`r: 13`, D1–2) | `src/render/canvasRenderer.ts` | **L2** | **Yes** (Tendon root collar) | **4/4 L2**: Idle coiled barb shimmer / Active dimmed cooldown + radial recharge arc + vibrating tether beam + ready pulse / Damaged fractures + flicker / Severed scar stub | Coiled bio-winch pod with barbed teal spearhead; renders glowing vibrating tension tether beam to enemies OR drifting Spore Mines |
| `BUMPER_SAC` | **M** (`r: 14.5`, D1–2) | `src/render/canvasRenderer.ts` | **L2** | **Yes** (Elastic root collar) | **4/4 L2**: Idle pressure-ring throb / Active dimmed cooldown + radial recharge arc + squash-on-bounce + ready pulse / Damaged fractures + flicker / Severed scar stub | Pressurized amber elastic bulb with internal bioluminescent pressure rings, squash-on-bounce pulse, thick 440ms shockwave rings |
| `CHITIN_PLATE` *(Chitin Bulwark)* | **L** (`r: 20`, D1 only) | `src/render/canvasRenderer.ts` | **L2** | **Yes** (Heavy armored root collar) | **4/4 L2**: Idle metallic bevel sheen / Active deflect sheen + Reactive Carapace flash / Damaged heavy slate fracture fissures + flicker / Severed scar stub | Oversized layered crescent carapace (`r: 20`) with metallic slate-blue bevels and rivet ridge that physically shields smaller organs behind it |
| `GRINDER_MAW` *(Leviathan Maw)* | **L** (`r: 19`, D1 only) | `src/render/canvasRenderer.ts` | **L2** | **Yes** (Broad jaw-muscle collar) | **4/4 L2**: Idle counter-oscillating mandibles / Active rapid chomp cycle + shred sparks / Damaged cracked jaw plates + red-orange flicker / Severed scar stub | Massive counter-oscillating crimson pincer mandibles (`r: 19`) with serrated inner teeth (`1.35×` Organ HP shred) |

---

## 2. Open-Water Arena, Biomass Blooms, Edible Scrap & Camera HUD (Visuals)

| Asset ID | Category | Implementation File | Tier | Procedural Details |
| :--- | :--- | :--- | :---: | :--- |
| `OPEN_WATER_BASIN` | Arena Backdrop | `src/render/canvasRenderer.ts` | **L2** | Deep `#060e16` 2300px open-water basin with concentric caustic rings, depth gridlines, and multi-layer screen-space parallax abyssal dust motes |
| `ABYSSAL_CURRENT_RIM` | Soft Boundary | `src/render/canvasRenderer.ts` | **L2** | Animated flowing teal current arcs & inward chevrons outside `r = 1040` signaling soft inward water currents (no lethal lava rim) |
| `REEF_ROCK` | Arena Cover | `src/render/canvasRenderer.ts` | **L2** | Faceted deep-slate basalt cover formations (`e = 0.7`) with mineral ridge highlights, barnacle accents, and impact dust rings |
| `SPORE_MINE` | Arena Toy | `src/render/canvasRenderer.ts` | **L2** | Drifting spiky amber-orange explosive hazard pod with 8 radial trigger studs, pulsing plasma core, and 10s translucent respawn arc |
| `BIOMASS_BLOOM` | Active Objective | `src/render/canvasRenderer.ts` | **L2** | Rotating bioluminescent teal-gold lotus bloom (`+45 HP`, limb regrow, 5s Supercharge) with orbiting spores; evolves into giant radiant **Golden Apex Bloom** at 40s (`+60 HP`, 10s Apex Surge) |
| `EDIBLE_SCRAP` | Pickup Entity | `src/render/canvasRenderer.ts` | **L2** | Tumbling bioluminescent severed organ chunk with soft cyan heal halo and lifetime fade pulse (`+18 HP` + regrows 1 severed limb) |
| `LIMB_HP_AND_COOLDOWN_ARCS` | On-Organ Diegetic UI | `src/render/canvasRenderer.ts` | **L2** | Dual on-organ readability: amber-to-crimson limb integrity arcs on damaged limbs + crisp white/accent radial cooldown recharge arcs & ready pulse rings |
| `AIM_RETICLE_SIGHTLINE` | Mouse-Aim HUD | `src/render/canvasRenderer.ts` | **L2** | Crisp world-space segmented crosshair reticle with faint dashed heading sightline from the player core |
| `EDGE_CHEVRONS` | Follow-Cam HUD | `src/render/canvasRenderer.ts` | **L2** | Off-screen directional edge chevrons with distance readouts tracking off-screen living rivals (enemy color) and active Biomass/Apex Blooms (cyan/gold) |
| `SYNERGY_ARC_LIVE` | Synergy Visual | `src/render/canvasRenderer.ts` | **L2** | Pulsing color-coded energy arcs connecting parent–child, proximity-adjacent, or **1-hop `CALCIFIED_SPINE` Neural Conduit** synergistic organs in combat and the Lab |
| `BOMB_GLOB` / `SIEGE_SLUG` | Synergy Shots | `src/render/canvasRenderer.ts` | **L2** | Blazing orange-yellow `BOMB_LOBBER` orb with dual-ring explosion and heavy piercing lime-steel `SIEGE_MORTAR` spearhead |
| `GRAVITY_VORTEX` / `MITOSIS_CLONE` | Mutation Visuals | `src/render/canvasRenderer.ts` | **L2** | Rotating dashed violet `GRAVITY_STOMACH` pull aura and translucent mini-clone carrying the frontmost intact organ |
| `FREEFORM_LAB_CANVAS` | Lab Overlay | `src/ui/CreatureLab.tsx` | **L2** | Interactive SVG blueprint with dynamic Core Body-Plan scaling, tapered organic root-collars, S/M/L size & depth validation tooltips, live direct & Spine-conduit synergy previews, Mirror X symmetry, and Gauntlet Bench Digest controls |

---

## 3. Object-Pooled Particle, Whip-Smear & Callout System (`src/render/particles.ts`, Max 450)

| Particle Type | Trigger | Tier | Visual Behavior |
| :--- | :--- | :---: | :--- |
| `CHITIN_BLOCK_SPARKS` | Impact absorbed by `CHITIN_PLATE` | **L2** | Crisp metallic white-slate angled ricochet sparks + cool steel deflect ring (`BLOCKED` callout) |
| `FLESH_HIT_ICHOR` | Impact on fleshy organ or Core | **L2** | Bright bioluminescent amber/ichor organic droplet spray + warm crimson-amber impact flash ring |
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
| `CHITIN_BLOCK` vs. `FLESH_HIT` | Armor deflect vs. fleshy impact | **L2** | Hollow calcified metallic knock (`CHITIN_BLOCK`) contrasted against damp organic low-pass tissue thud (`FLESH_HIT`) |
| `SPIKE_HIT` / `SUPERHEATED_HIT` | Spike / Plasma puncture | **L2** | Dual metallic triangle clang + high-pass plasma sizzle layer when superheated |
| `BUMPER_BOING` / `BUMPER_BLAST` / `SLINGSHOT_BLAST` | Elastic bumper / whip blast | **L2** | Rubberized pitch-bend boing + deep air-cannon thump |
| `JET_BURST` | Jet Flagella burst / Pinball reset | **L2** | Bandpass-filtered noise whoosh with sweeping cutoff |
| `SPITTER_FIRE` / `ACID_HIT` / `SIEGE_HIT` | Spitter / Acid / Siege shots | **L2** | Pressurized gloop pop + high-pass sizzle burst |
| `HARPOON_FIRE` / `HARPOON_LATCH` | Harpoon launch / latch | **L2** | Sawtooth zip ramp + crisp dual-tone square barb clink |
| `GRINDER_SHRED` | Grinder Maw / Meat Hook | **L2** | Gritty sawtooth buzz pulse |
| `BLISTER_EXPLODE` / `MINE_EXPLODE` / `BOMB_EXPLODE` / `REACTIVE_BLAST` | Explosive detonations | **L2** | Sub-bass 105 Hz -> 28 Hz drop + low-pass roar noise tail |
| `CHAIN_TRIGGER` / `GRAVITY_PULL` / `MITOSIS_SPAWN` / `VAMPIRISM_HEAL` | Rule-Bender mutation triggers | **L2** | Distinct chime/pop/sub-pulse procedural feedback cues |
| `CREATURE_KO` | Creature defeated | **L2** | Deep 3-voice abyssal KO chord |
