import type { SVGProps } from 'react';
import type {
  ChassisId,
  EffectId,
  FactionId,
  TargetDirective,
  TriggerId,
} from '../sim/types.ts';

type IconProps = SVGProps<SVGSVGElement>;

function baseProps(props: IconProps): IconProps {
  return {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.85,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
    ...props,
  };
}

export function ChassisIcon({
  chassis,
  ...props
}: IconProps & { chassis: ChassisId }) {
  if (chassis === 'VANGUARD') {
    return (
      <svg {...baseProps(props)}>
        <path d="M12 3L4.5 6.2v5.3c0 4.6 3.1 8.4 7.5 9.8 4.4-1.4 7.5-5.2 7.5-9.8V6.2L12 3z" />
        <path d="M12 7v9" />
        <path d="M8.5 10.5h7" />
      </svg>
    );
  }
  if (chassis === 'SKIRMISHER') {
    return (
      <svg {...baseProps(props)}>
        <path d="M4.5 19.5l5.5-5.5" />
        <path d="M7.5 11.5L18.5 4.5l-3.5 11-4-4-3.5 0z" />
        <path d="M14.5 19.5l5-5" />
        <path d="M13.5 15.5l4 4" />
      </svg>
    );
  }
  return (
    <svg {...baseProps(props)}>
      <path d="M12 3l6 9-6 9-6-9 6-9z" />
      <circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none" />
      <path d="M4 12h2M18 12h2" />
    </svg>
  );
}

export function TriggerIcon({
  trigger,
  ...props
}: IconProps & { trigger: TriggerId }) {
  if (trigger === 'ON_ENGAGE') {
    return (
      <svg {...baseProps(props)}>
        <path d="M4 12h13" />
        <path d="M13 6l6 6-6 6" />
        <path d="M4 7v10" />
      </svg>
    );
  }
  if (trigger === 'ON_FIRST_HIT') {
    return (
      <svg {...baseProps(props)}>
        <path d="M12 2.5l2.2 5.3L20 9l-4.5 3.6L17 18.5l-5-3-5 3 1.5-5.9L4 9l5.8-1.2L12 2.5z" />
      </svg>
    );
  }
  if (trigger === 'ON_LOW_HP') {
    return (
      <svg {...baseProps(props)}>
        <path d="M12 20.5s-7.5-4.8-7.5-10.2A4.3 4.3 0 0112 7.2a4.3 4.3 0 017.5 3.1c0 5.4-7.5 10.2-7.5 10.2z" />
        <path d="M8.5 12h2.2l1.2-2.4 1.4 4.2 1-1.8h1.8" />
      </svg>
    );
  }
  if (trigger === 'ON_DEATH') {
    return (
      <svg {...baseProps(props)}>
        <path d="M6.5 14.5A5.5 5.5 0 1117.5 14.5v2a1.5 1.5 0 01-1.5 1.5h-1v2h-6v-2H8a1.5 1.5 0 01-1.5-1.5v-2z" />
        <circle cx="9.8" cy="11.5" r="1.2" fill="currentColor" stroke="none" />
        <circle cx="14.2" cy="11.5" r="1.2" fill="currentColor" stroke="none" />
      </svg>
    );
  }
  // ON_EVERY_5S
  return (
    <svg {...baseProps(props)}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3.2 2" />
      <path d="M9.5 2.5h5" />
    </svg>
  );
}

export function EffectIcon({
  effect,
  ...props
}: IconProps & { effect: EffectId }) {
  switch (effect) {
    case 'SPAWN_MINIONS':
      return (
        <svg {...baseProps(props)}>
          <path d="M12 4l3 6-3-1.4L9 10l3-6z" />
          <path d="M6.5 13.5l3 6-3-1.4-3 1.4 3-6z" />
          <path d="M17.5 13.5l3 6-3-1.4-3 1.4 3-6z" />
        </svg>
      );
    case 'SHOCKWAVE':
      return (
        <svg {...baseProps(props)}>
          <circle cx="12" cy="12" r="3" />
          <circle cx="12" cy="12" r="7.5" strokeDasharray="3.5 3" />
          <path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22" />
        </svg>
      );
    case 'MIASMA_POOL':
      return (
        <svg {...baseProps(props)}>
          <ellipse cx="12" cy="16.5" rx="8.5" ry="3.8" />
          <circle cx="9" cy="10" r="1.8" />
          <circle cx="14.8" cy="7.2" r="2.2" />
          <circle cx="13" cy="12.2" r="1.1" />
        </svg>
      );
    case 'SIPHON_TETHER':
      return (
        <svg {...baseProps(props)}>
          <circle cx="5.5" cy="17.5" r="2.5" />
          <circle cx="18.5" cy="6.5" r="2.5" />
          <path d="M7.6 15.8c2.6-3.2 5.4-1.8 8.8-7.6" />
          <path d="M11 10.5l2.5-1.2-1 2.7" />
        </svg>
      );
    case 'WARD_PULSE':
      return (
        <svg {...baseProps(props)}>
          <polygon points="12,3 19.5,7.3 19.5,16.7 12,21 4.5,16.7 4.5,7.3" />
          <polygon points="12,7.5 15.8,9.8 15.8,14.2 12,16.5 8.2,14.2 8.2,9.8" />
        </svg>
      );
    case 'ACID_BILE':
      return (
        <svg {...baseProps(props)}>
          <path d="M12 3.2c3.2 4.6 6 7.7 6 11.1a6 6 0 11-12 0c0-3.4 2.8-6.5 6-11.1z" />
          <circle cx="10.2" cy="14.5" r="1.2" fill="currentColor" stroke="none" />
          <circle cx="13.8" cy="12.2" r="0.9" fill="currentColor" stroke="none" />
        </svg>
      );
    case 'SOUL_SHACKLE':
      return (
        <svg {...baseProps(props)}>
          <rect x="3.5" y="12.2" width="7.5" height="4.8" rx="2.4" transform="rotate(-38 7.2 14.6)" />
          <rect x="13" y="7" width="7.5" height="4.8" rx="2.4" transform="rotate(-38 16.8 9.4)" />
          <path d="M9.6 13.8l4.8-3.6" />
        </svg>
      );
    case 'ARC_TESLA':
      return (
        <svg {...baseProps(props)}>
          <path d="M13.5 2.5L5.5 13h5.5l-1 8.5L18.5 11H13l.5-8.5z" />
        </svg>
      );
  }
}

export function DirectiveIcon({
  directive,
  ...props
}: IconProps & { directive: TargetDirective }) {
  if (directive === 'NEAREST') {
    return (
      <svg {...baseProps(props)}>
        <circle cx="12" cy="12" r="6.5" />
        <path d="M12 3v3M12 18v3M3 12h3M18 12h3" />
      </svg>
    );
  }
  if (directive === 'HIGHEST_MASS') {
    return (
      <svg {...baseProps(props)}>
        <path d="M4 18h16" />
        <path d="M6.5 18L8 10h8l1.5 8" />
        <path d="M9 10l1.2-4h3.6L15 10" />
      </svg>
    );
  }
  if (directive === 'LOWEST_HP') {
    return (
      <svg {...baseProps(props)}>
        <path d="M12 3v12" />
        <path d="M8.5 11.5L12 15l3.5-3.5" />
        <path d="M5 19.5h14" />
      </svg>
    );
  }
  // BACKLINE (Flanker)
  return (
    <svg {...baseProps(props)}>
      <path d="M5 18c0-7 4-11 13-11" />
      <path d="M14.5 3.8L18.5 7l-4 3.4" />
      <circle cx="18.5" cy="16.5" r="2.2" />
    </svg>
  );
}

export function FactionCrestIcon({
  faction,
  ...props
}: IconProps & { faction: FactionId }) {
  if (faction === 'FLESH_WEAVERS') {
    return (
      <svg {...baseProps(props)}>
        <path d="M12 3c4.2 2.4 7 5.8 7 10a7 7 0 11-14 0c0-4.2 2.8-7.6 7-10z" />
        <path d="M9 11l6 4M15 11l-6 4" />
        <path d="M12 8v8" />
      </svg>
    );
  }
  if (faction === 'BARROW_COURT') {
    return (
      <svg {...baseProps(props)}>
        <path d="M4.5 17.5l1.5-9 6 4 6-4 1.5 9H4.5z" />
        <path d="M12 4.5l1.6 3.2-1.6 1.8-1.6-1.8L12 4.5z" />
        <path d="M6 20.5h12" />
      </svg>
    );
  }
  if (faction === 'CLOCKWORK_GUILD') {
    return (
      <svg {...baseProps(props)}>
        <circle cx="12" cy="12" r="3.5" />
        <path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M18.4 5.6l-1.8 1.8M7.4 16.6l-1.8 1.8" />
        <circle cx="12" cy="12" r="6.8" strokeDasharray="3 2.5" />
      </svg>
    );
  }
  // NEUTRAL
  return (
    <svg {...baseProps(props)}>
      <path d="M6 3.5h12v10.5l-6 6-6-6V3.5z" />
      <path d="M9.5 9h5M12 6.5v7.5" />
    </svg>
  );
}

export function EssenceOrbIcon(props: IconProps) {
  return (
    <svg {...baseProps(props)}>
      <circle cx="12" cy="12" r="7.5" fill="currentColor" fillOpacity="0.18" />
      <path d="M12 6.5l3.5 5.5-3.5 5.5-3.5-5.5L12 6.5z" fill="currentColor" stroke="none" />
    </svg>
  );
}
