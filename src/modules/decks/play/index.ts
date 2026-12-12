// What the other areas and the module root use of decks/play (ADR 0029).
export * from "./client";
export { computeGroupOdds, type GroupOddsReport } from "./domain/group-odds";
export {
  castCurvesOf,
  COMMANDER_WORD,
  makeDrawSample,
  type CastDeckView,
  type CastReport,
} from "./application/draw-sample";
