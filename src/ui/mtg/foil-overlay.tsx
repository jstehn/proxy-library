import type { FoilTreatment } from "@/shared/mtg";

const TREATMENT_CLASS: Record<Exclude<FoilTreatment, "none">, string> = {
  standard: "foil-treatment-standard",
  etched: "foil-treatment-etched",
  surge: "foil-treatment-surge",
  galaxy: "foil-treatment-galaxy",
  fracture: "foil-treatment-fracture",
  halo: "foil-treatment-halo",
  confetti: "foil-treatment-confetti",
  textured: "foil-treatment-textured",
  raised: "foil-treatment-raised",
  rainbow: "foil-treatment-rainbow",
  oilslick: "foil-treatment-oilslick",
  stepandcompleat: "foil-treatment-stepandcompleat",
  neonink: "foil-treatment-neonink",
};

type FoilOverlayProps = Readonly<{
  treatment: FoilTreatment;
  /** Animate the sheen (for pack reveals and modal previews; keep false in dense card grids). */
  animated?: boolean;
  className?: string;
}>;

/** Decorative overlay rendering the card's foil treatment (`standard`, `surge`, `galaxy`, etc.). */
export function FoilOverlay(props: FoilOverlayProps) {
  const { treatment, animated = false, className = "" } = props;
  if (treatment === "none") return null;

  const classes = [
    "foil-overlay",
    TREATMENT_CLASS[treatment],
    animated ? "foil-animated" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return <span aria-hidden className={classes} />;
}
