import type { SVGProps } from 'react';
import type { ChassisId, FactionId } from '../sim/types.ts';

/**
 * Generated dark-fantasy painted concept artworks for each faction warband.
 * Served directly from /src/assets/images/ (copied to dist/src/assets on build).
 */
export const FACTION_WARBAND_ART: Record<FactionId, string> = {
  FLESH_WEAVERS: '/src/assets/images/flesh_weavers_warband_1797435387515.jpg',
  BARROW_COURT: '/src/assets/images/barrow_court_warband_1797435386237.jpg',
  CLOCKWORK_GUILD: '/src/assets/images/clockwork_guild_warband_1797435387249.jpg',
  NEUTRAL: '/src/assets/images/iron_covenant_warband_1797435388395.jpg',
};

interface FactionUnitPortraitProps extends SVGProps<SVGSVGElement> {
  faction?: FactionId;
  chassis: ChassisId;
}

function baseSvg(props: SVGProps<SVGSVGElement>): SVGProps<SVGSVGElement> {
  return {
    viewBox: '0 0 32 32',
    fill: 'none',
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
    ...props,
  };
}

/**
 * Unique multi-tone inline vector unit portrait emblem for every (FactionId × ChassisId) pair.
 */
export function FactionUnitPortrait({
  faction = 'NEUTRAL',
  chassis,
  ...props
}: FactionUnitPortraitProps) {
  // === FLESH-WEAVERS (Bio-Chitin & Acid-Lime) ===
  if (faction === 'FLESH_WEAVERS') {
    if (chassis === 'VANGUARD') {
      // Carapace Juggernaut: spiked chitin helm & serrated bone shield
      return (
        <svg {...baseSvg(props)}>
          <path
            d="M16 3L7 7.5v8.2c0 6.1 3.9 10.6 9 13.3 5.1-2.7 9-7.2 9-13.3V7.5L16 3z"
            fill="#1b2a19"
            stroke="#84cc16"
            strokeWidth="1.8"
          />
          <path
            d="M7 10l-2.5-1.5M25 10l2.5-1.5M8 16l-2.5 0.5M24 16l2.5 0.5"
            stroke="#bef264"
            strokeWidth="1.6"
          />
          <path
            d="M16 7v17M11 12.5c2.2 1.2 7.8 1.2 10 0M11.5 17.5c2 1 7 1 9 0"
            stroke="#a3e635"
            strokeWidth="1.6"
          />
          <circle cx="13" cy="10.2" r="1.4" fill="#d9f99d" />
          <circle cx="19" cy="10.2" r="1.4" fill="#d9f99d" />
        </svg>
      );
    }
    if (chassis === 'SKIRMISHER') {
      // Stalker Mantis: curved serrated scythe claws & insectoid eyes
      return (
        <svg {...baseSvg(props)}>
          <path
            d="M6 24c0-9 4-15 10-18M26 24c0-9-4-15-10-18"
            stroke="#a3e635"
            strokeWidth="2.2"
          />
          <path
            d="M9 19l-3.5-2M23 19l3.5-2M11 13l-3-1.5M21 13l3-1.5"
            stroke="#bef264"
            strokeWidth="1.5"
          />
          <path
            d="M16 11l4.5 6.5L16 25l-4.5-7.5L16 11z"
            fill="#1c2c18"
            stroke="#84cc16"
            strokeWidth="1.6"
          />
          <circle cx="14.2" cy="16.5" r="1.3" fill="#ecfccb" />
          <circle cx="17.8" cy="16.5" r="1.3" fill="#ecfccb" />
        </svg>
      );
    }
    // Bile Splicer: hooded alchemist cowl & glowing venom flask
    return (
      <svg {...baseSvg(props)}>
        <path
          d="M16 4l8 9-2.2 12H10.2L8 13l8-9z"
          fill="#182616"
          stroke="#84cc16"
          strokeWidth="1.7"
        />
        <path
          d="M13.5 14h5l2 7.5a3.5 3.5 0 0 1-3.4 4.2h-2.2a3.5 3.5 0 0 1-3.4-4.2l2-7.5z"
          fill="#4d7c0f"
          stroke="#d9f99d"
          strokeWidth="1.5"
        />
        <circle cx="14.5" cy="10.2" r="1.1" fill="#ecfccb" />
        <circle cx="17.5" cy="10.2" r="1.1" fill="#ecfccb" />
        <circle cx="16" cy="20.5" r="2.2" fill="#bef264" />
      </svg>
    );
  }

  // === BARROW COURT (Necrotic Bone & Spectral Amethyst) ===
  if (faction === 'BARROW_COURT') {
    if (chassis === 'VANGUARD') {
      // Bone Warden: horned skull & runed gravestone shield
      return (
        <svg {...baseSvg(props)}>
          <path
            d="M9 11C5.5 9.5 5 5.8 7 3.8M23 11c3.5-1.5 4-5.2 2-7.2"
            stroke="#e9d5ff"
            strokeWidth="2.1"
          />
          <path
            d="M10 8.5h12l2 7.5c0 6.5-3.5 10.2-8 12.5-4.5-2.3-8-6-8-12.5l2-7.5z"
            fill="#1e1530"
            stroke="#a855f7"
            strokeWidth="1.8"
          />
          <circle cx="13" cy="14.5" r="1.7" fill="#d8b4fe" />
          <circle cx="19" cy="14.5" r="1.7" fill="#d8b4fe" />
          <path d="M16 17.5v3.5M13 22.5h6" stroke="#c084fc" strokeWidth="1.6" />
        </svg>
      );
    }
    if (chassis === 'SKIRMISHER') {
      // Wraith Reaver: crossed curved violet ghost scythes
      return (
        <svg {...baseSvg(props)}>
          <path
            d="M7 25L21 7c3.5 1.2 5.2 4.4 4.8 8.2"
            stroke="#d8b4fe"
            strokeWidth="2.1"
          />
          <path
            d="M25 25L11 7c-3.5 1.2-5.2 4.4-4.8 8.2"
            stroke="#a855f7"
            strokeWidth="2.1"
          />
          <path
            d="M16 12l3.8 5.2L16 23l-3.8-5.8L16 12z"
            fill="#241538"
            stroke="#e9d5ff"
            strokeWidth="1.5"
          />
          <circle cx="16" cy="16.8" r="1.5" fill="#f3e8ff" />
        </svg>
      );
    }
    // Lich Prelate: amethyst soul phylactery + orbiting bone shards
    return (
      <svg {...baseSvg(props)}>
        <path
          d="M16 5l7.5 11L16 27 8.5 16 16 5z"
          fill="#26143d"
          stroke="#c084fc"
          strokeWidth="1.8"
        />
        <path d="M16 9.5l3.8 6.5L16 22.5 12.2 16 16 9.5z" fill="#e9d5ff" />
        <path
          d="M5 10l2 1.8M27 10l-2 1.8M5 22l2-1.8M27 22l-2-1.8"
          stroke="#e2d9f3"
          strokeWidth="2"
        />
      </svg>
    );
  }

  // === CLOCKWORK GUILD (Burnished Brass & Electric Cyan) ===
  if (faction === 'CLOCKWORK_GUILD') {
    if (chassis === 'VANGUARD') {
      // Aegis Automaton: riveted brass helm + glowing furnace & copper capacitor shield
      return (
        <svg {...baseSvg(props)}>
          <path
            d="M10.5 4.5h11l5.5 5.5v11l-5.5 6.5h-11L5 21V10l5.5-5.5z"
            fill="#261c12"
            stroke="#f59e0b"
            strokeWidth="1.9"
          />
          <rect
            x="10.5"
            y="10"
            width="11"
            height="12"
            rx="2"
            fill="#141923"
            stroke="#38bdf8"
            strokeWidth="1.5"
          />
          <path d="M13 14h6M13 18h6" stroke="#fb923c" strokeWidth="1.9" />
          <circle cx="8" cy="11" r="1.1" fill="#fde68a" />
          <circle cx="24" cy="11" r="1.1" fill="#fde68a" />
          <circle cx="8" cy="20" r="1.1" fill="#fde68a" />
          <circle cx="24" cy="20" r="1.1" fill="#fde68a" />
        </svg>
      );
    }
    if (chassis === 'SKIRMISHER') {
      // Gyro-Strider: twin toothed buzz-saw blades & brass pinion core
      return (
        <svg {...baseSvg(props)}>
          <circle cx="10.5" cy="16" r="6" fill="#1d2432" stroke="#e2e8f0" strokeWidth="1.7" />
          <circle cx="21.5" cy="16" r="6" fill="#1d2432" stroke="#e2e8f0" strokeWidth="1.7" />
          <path
            d="M10.5 8v2M10.5 22v2M4.5 16h2M21.5 8v2M21.5 22v2M25.5 16h2"
            stroke="#f59e0b"
            strokeWidth="1.8"
          />
          <path
            d="M16 6l4 10-4 10-4-10 4-10z"
            fill="#78350f"
            stroke="#fbbf24"
            strokeWidth="1.6"
          />
          <circle cx="16" cy="16" r="2.1" fill="#7dd3fc" />
        </svg>
      );
    }
    // Tesla Coilwright: dual copper coils sparking electric cyan arc
    return (
      <svg {...baseSvg(props)}>
        <rect x="6" y="10" width="4.5" height="14" rx="1.5" fill="#78350f" stroke="#f59e0b" strokeWidth="1.5" />
        <rect x="21.5" y="10" width="4.5" height="14" rx="1.5" fill="#78350f" stroke="#f59e0b" strokeWidth="1.5" />
        <path d="M6 14h4.5M6 18h4.5M21.5 14H26M21.5 18H26" stroke="#fde68a" strokeWidth="1.2" />
        <path
          d="M8.5 9.5L13 6l2.5 5 3-5.5L23.5 9.5"
          stroke="#7dd3fc"
          strokeWidth="2"
        />
        <circle cx="16" cy="18.5" r="4" fill="#0c4a6e" stroke="#38bdf8" strokeWidth="1.7" />
        <circle cx="16" cy="18.5" r="1.7" fill="#e0f2fe" />
      </svg>
    );
  }

  // === IRON COVENANT (Forged Steel & Amber-Gold) ===
  if (chassis === 'VANGUARD') {
    // Iron Bastion: gilded kite tower shield & knight cross
    return (
      <svg {...baseSvg(props)}>
        <path
          d="M16 4L6.5 8v7.6c0 6.1 4 10.6 9.5 12.8 5.5-2.2 9.5-6.7 9.5-12.8V8L16 4z"
          fill="#1b2333"
          stroke="#e2e8f0"
          strokeWidth="1.8"
        />
        <path
          d="M16 7.5v16M10.5 13h11"
          stroke="#f59e0b"
          strokeWidth="2.1"
        />
        <circle cx="16" cy="13" r="2.1" fill="#fde68a" />
      </svg>
    );
  }
  if (chassis === 'SKIRMISHER') {
    // Daggerblade: crossed curved mercenary daggers
    return (
      <svg {...baseSvg(props)}>
        <path d="M6.5 25.5L24.5 7.5" stroke="#f8fafc" strokeWidth="2.2" />
        <path d="M25.5 25.5L7.5 7.5" stroke="#cbd5e1" strokeWidth="2.2" />
        <path d="M8.5 19.5l4 4M23.5 19.5l-4 4" stroke="#f59e0b" strokeWidth="2.1" />
        <circle cx="16" cy="16" r="2.2" fill="#fbbf24" />
      </svg>
    );
  }
  // Runesmith: brass astrolabe ring & radiant golden crystal
  return (
    <svg {...baseSvg(props)}>
      <circle cx="16" cy="16" r="10" stroke="#f59e0b" strokeWidth="1.5" strokeDasharray="4 2.5" />
      <path
        d="M16 5.5l6.5 10.5L16 26.5 9.5 16 16 5.5z"
        fill="#1e293b"
        stroke="#fbbf24"
        strokeWidth="1.8"
      />
      <circle cx="16" cy="16" r="2.6" fill="#fef3c7" />
    </svg>
  );
}
