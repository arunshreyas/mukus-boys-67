/**
 * Design tokens extracted verbatim from app/page.tsx so every portal, layout,
 * and interactive surface maintains visual continuity with the landing page.
 */
export const TOKENS = {
  colors: {
    bgCanvas: "#09090B",
    bgSection: "#0C0C0E",
    bgSurface: "#111113",
    bgElevated: "#18181B",
    bgElevatedHover: "#1F1F23",
    border: "#27272A",
    textPrimary: "#FAFAFA",
    textSecondary: "#A1A1AA",
    textMuted: "#71717A",
    statusSuccess: "#22C55E",
    statusWarning: "#F59E0B",
    statusDanger: "#EF4444",
  },
  layout: {
    maxContainer: "max-w-[1200px] mx-auto px-4 md:px-6",
    maxNavBar: "max-w-[1140px] mx-auto",
  },
} as const;
