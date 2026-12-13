// How draft settings are described to players.

const BOOSTER_NAMES: Readonly<Record<string, string>> = {
  play: "Play Booster",
  draft: "Draft Booster",
  default: "Booster",
};

export function boosterLabel(boosterType: string): string {
  return BOOSTER_NAMES[boosterType] ?? boosterType;
}

const STYLE_NAMES: Readonly<Record<string, string>> = {
  booster: "draft",
  sealed: "sealed",
  cube: "cube draft",
  rochester: "Rochester draft",
  winston: "Winston draft",
};

/** "draft" or "sealed", as in "Bloomburrow sealed". */
export function styleLabel(style: string): string {
  return STYLE_NAMES[style] ?? style;
}

export function timerLabel(secondsPerPick: number | null, shrinking = false): string {
  if (secondsPerPick === null) return "no pick timer";
  const suffix = shrinking ? " (shrinking)" : "";
  if (secondsPerPick % 60 === 0) {
    const minutes = secondsPerPick / 60;
    return `${minutes} minute${minutes === 1 ? "" : "s"} a pick${suffix}`;
  }
  return `${secondsPerPick} seconds a pick${suffix}`;
}

/** Host-set away grace budget as a short label ("no grace", "5m grace", "90s grace"). */
export function graceBudgetLabel(graceBudgetSeconds: number): string {
  if (graceBudgetSeconds === 0) return "no grace";
  if (graceBudgetSeconds % 60 === 0) {
    const minutes = graceBudgetSeconds / 60;
    return `${minutes}m grace`;
  }
  return `${graceBudgetSeconds}s grace`;
}

/** Seconds as "1:05" for a countdown. */
export function clockText(seconds: number): string {
  const whole = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
