import type { CSSProperties } from "react";
import "@mui/material/styles";
import "@mui/material/Typography";

/** Palette and typography additions used by the theme and src/components/ui. */
declare module "@mui/material/styles" {
  interface PaletteColor {
    /** Material 3 container tone: the tinted fill for this colour. */
    container?: string;
    /** Text and icons on `container`. */
    onContainer?: string;
  }
  interface SimplePaletteColorOptions {
    container?: string;
    onContainer?: string;
  }

  interface MarkerPalette {
    /** "With the doctor now": the one highlight (a background behind text.primary). */
    main: string;
    /** Rows of the patient with the doctor in lists. */
    container: string;
    /** The marker as a small status dot. */
    ink: string;
  }
  interface SurfacesPalette {
    low: string;
    container: string;
    high: string;
    inverse: string;
    onInverse: string;
  }
  interface OutlinePalette {
    /** Control boundaries (3:1). */
    main: string;
    /** Hairlines between rows. */
    variant: string;
    /** Table header rule, disabled-with-reason inset. */
    strong: string;
  }

  interface Palette {
    marker: MarkerPalette;
    surfaces: SurfacesPalette;
    outline: OutlinePalette;
  }
  interface PaletteOptions {
    marker?: MarkerPalette;
    surfaces?: SurfacesPalette;
    outline?: OutlinePalette;
  }

  interface TypeText {
    /** Meta, hints, placeholders (4.5:1 on every surface and tinted fill). */
    muted: string;
  }

  interface TypographyVariants {
    numeral: CSSProperties;
    numeralNow: CSSProperties;
    mono: CSSProperties;
  }
  interface TypographyVariantsOptions {
    numeral?: CSSProperties;
    numeralNow?: CSSProperties;
    mono?: CSSProperties;
  }
}

declare module "@mui/material/Typography" {
  interface TypographyPropsVariantOverrides {
    numeral: true;
    numeralNow: true;
    mono: true;
  }
}
