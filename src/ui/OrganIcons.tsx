import React from "react";
import { ORGAN_SPECS } from "../config.ts";
import type { OrganId } from "../sim/types.ts";

interface OrganIconProps {
  organId: OrganId;
  size?: number;
  className?: string;
}

/**
 * Clean vector SVG icons matching each organ's L2 Canvas silhouette.
 */
export const OrganIcon: React.FC<OrganIconProps> = ({
  organId,
  size = 24,
  className = "",
}) => {
  const color = ORGAN_SPECS[organId].accentColor;

  switch (organId) {
    case "JET_FLAGELLA":
      return (
        <svg width={size} height={size} viewBox="0 0 28 28" fill="none" className={className}>
          <path d="M5 10L13 8V20L5 18V10Z" fill="#0c4a6e" stroke={color} strokeWidth="1.8" />
          <path d="M13 11C17 9 19 13 24 10" stroke={color} strokeWidth="2" strokeLinecap="round" />
          <path d="M13 17C17 19 19 15 24 18" stroke="#7dd3fc" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case "BONE_SPIKE":
      return (
        <svg width={size} height={size} viewBox="0 0 28 28" fill="none" className={className}>
          <circle cx="7" cy="14" r="4" fill="#334155" />
          <path d="M6 8.5L15 10.5L25 14L15 17.5L6 19.5V8.5Z" fill="#f1f5f9" stroke="#94a3b8" strokeWidth="1.4" />
          <path d="M9 14H22" stroke="#ffffff" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
      );
    case "BUMPER_SAC":
      return (
        <svg width={size} height={size} viewBox="0 0 28 28" fill="none" className={className}>
          <circle cx="14" cy="14" r="9.5" fill="#d97706" stroke="#fde68a" strokeWidth="2" />
          <path d="M14 8A6 6 0 0 1 20 14" stroke="#ffffff" strokeWidth="1.8" strokeLinecap="round" opacity="0.7" />
        </svg>
      );
    case "HARPOON_TENDRIL":
      return (
        <svg width={size} height={size} viewBox="0 0 28 28" fill="none" className={className}>
          <circle cx="8" cy="14" r="5" fill="#134e4a" stroke={color} strokeWidth="1.8" />
          <path d="M11 14H22M17 9L24 14L17 19" stroke="#5eead4" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "RECOIL_SPITTER":
      return (
        <svg width={size} height={size} viewBox="0 0 28 28" fill="none" className={className}>
          <rect x="4" y="8" width="15" height="12" rx="4" fill="#365314" stroke={color} strokeWidth="1.8" />
          <circle cx="21" cy="14" r="3.8" fill="#bef264" />
        </svg>
      );
    case "GRINDER_MAW":
      return (
        <svg width={size} height={size} viewBox="0 0 28 28" fill="none" className={className}>
          <circle cx="8" cy="14" r="4.5" fill="#881337" stroke={color} strokeWidth="1.6" />
          <path d="M10 11L22 6L24 11L15 12.5Z" fill={color} />
          <path d="M10 17L22 22L24 17L15 15.5Z" fill={color} />
        </svg>
      );
    case "VOLATILE_BLISTER":
      return (
        <svg width={size} height={size} viewBox="0 0 28 28" fill="none" className={className}>
          <circle cx="14" cy="14" r="9" fill="#b91c1c" stroke="#fca5a5" strokeWidth="1.8" />
          <circle cx="14" cy="14" r="4" fill="#fef08a" opacity="0.85" />
          <path d="M9 10L14 14L19 11M14 14L16 20" stroke="#fef08a" strokeWidth="1.3" strokeLinecap="round" />
        </svg>
      );
    case "CHITIN_PLATE":
      return (
        <svg width={size} height={size} viewBox="0 0 28 28" fill="none" className={className}>
          <path
            d="M11 4.5C18 6 22 10 22 14C22 18 18 22 11 23.5L9 19.5C13.5 18.5 16 16.5 16 14C16 11.5 13.5 9.5 9 8.5L11 4.5Z"
            fill="#475569"
            stroke="#cbd5e1"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
};
