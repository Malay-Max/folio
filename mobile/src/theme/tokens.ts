export const COLORS = {
  // Warm Scholarly Companion Tokens (PipFolio Stitch Design System)
  canvas: "#FDF8F2",
  surfaceLow: "#F6EFE6",
  surfaceCard: "#FFFFFF",
  surfaceWarmTint: "#FFF8F5",
  surfaceContainer: "#FFEADD",
  surfaceContainerHigh: "#FFE3D0",
  borderHairline: "#EADFD3",
  borderStrong: "#CCAC95",

  // Primary Terracotta
  primary: "#D96B43",
  primaryHover: "#C25832",
  primaryDeep: "#A1411D",
  primarySoft: "#FCECE5",
  onPrimary: "#FFF7F5",

  // Secondary Botanical Sage
  secondary: "#4F7A65",
  secondaryDeep: "#3D6853",
  secondarySoft: "#E6F0EB",
  secondaryContainer: "#BEEDD3",
  onSecondary: "#FFFFFF",

  // Tertiary Honey Amber
  tertiary: "#E59F3C",
  tertiaryDeep: "#855400",
  tertiarySoft: "#FDF3DC",
  tertiaryFixed: "#FFB550",

  // Ink Typography
  textPrimary: "#2B221D",
  textSecondary: "#736358",
  textMuted: "#917561",

  // Semantic
  error: "#C84B4B",
  errorDeep: "#A83836",
  errorSoft: "#FCE8E8",

  // Pip Palette
  pipFur: "#D96B43",
  pipCream: "#FFF8F0",
  pipEspresso: "#3B2820",
  pipBrass: "#D4A34A",
  pipScarf: "#4F7A65",
  pipScarfDark: "#3D6853",
} as const;

export const READER_PAPER_THEMES = {
  vellum: {
    id: "vellum",
    label: "Warm Vellum",
    bg: "#FDF8F2",
    cardBg: "#FFFFFF",
    text: "#2B221D",
    muted: "#736358",
    codeBg: "#F6EFE6",
    border: "#EADFD3",
    accent: "#D96B43",
  },
  sepia: {
    id: "sepia",
    label: "Parchment Sepia",
    bg: "#F4ECD8",
    cardBg: "#FAF4E4",
    text: "#3A2C22",
    muted: "#75604F",
    codeBg: "#EADFC7",
    border: "#DCCCB2",
    accent: "#B85530",
  },
  dark: {
    id: "dark",
    label: "Night Desk",
    bg: "#181412",
    cardBg: "#221D1A",
    text: "#EDE4DC",
    muted: "#B3A397",
    codeBg: "#2C2521",
    border: "#3D332D",
    accent: "#EE7B51",
  },
} as const;

export type ReaderPaperMode = keyof typeof READER_PAPER_THEMES;

export const FONTS = {
  serifRegular: "Literata_400Regular",
  serifSemiBold: "Literata_600SemiBold",
  serifBold: "Literata_700Bold",
  sansRegular: "PlusJakartaSans_400Regular",
  sansMedium: "PlusJakartaSans_500Medium",
  sansSemiBold: "PlusJakartaSans_600SemiBold",
  sansBold: "PlusJakartaSans_700Bold",
  monoRegular: "JetBrainsMono_400Regular",
  monoMedium: "JetBrainsMono_500Medium",
} as const;

export const RADII = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  pill: 9999,
} as const;

export const SHADOWS = {
  card: {
    shadowColor: "#3B2820",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 16,
    elevation: 3,
  },
  subtle: {
    shadowColor: "#3B2820",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 1,
  },
} as const;
