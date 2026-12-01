// 17Lands public game data, behind an anti-corruption layer (design doc 77, ADR 0032, ADR 0007).
// Only the public data dumps (CC BY 4.0), never the site's API: their usage guidelines ask people
// not to scrape it. One dump is a gzipped CSV of every Arena game of a set, probably hundreds of MB,
// so it's read as it downloads: bytes → gunzip → lines → a running tally. Nothing is kept on disk.
import { Readable } from "node:stream";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { createInterface } from "node:readline";
import { createGunzip } from "node:zlib";
import Papa from "papaparse";
import { HttpError, type Fetch } from "@/shared/http";
import type { LimitedFormat, SeventeenLandsGateway } from "../application/ports";
import {
  cardTotals,
  gameDataColumns,
  newTally,
  tallyGame,
  type CardGameTotals,
} from "../domain/limited-ratings";

/** Where 17Lands' public datasets page links its game data files. */
const GAME_DATA_BASE = "https://data.17landscapes.com/analysis_data/game_data";

export function gameDataUrl(expansion: string, format: LimitedFormat): string {
  return `${GAME_DATA_BASE}/game_data_public.${expansion}.${format}.csv.gz`;
}

/** One CSV line's fields. Game rows are numbers and short codes, so most need no quote handling. */
export function csvFields(line: string): string[] {
  if (!line.includes('"')) return line.split(",");
  return Papa.parse<string[]>(line, { header: false }).data[0] ?? [];
}

/** Totals one dump's lines: the header first, then one game per line. */
export async function totalsFromLines(lines: AsyncIterable<string>): Promise<CardGameTotals[]> {
  let tally: ReturnType<typeof newTally> | null = null;
  for await (const line of lines) {
    if (line.trim() === "") continue;
    if (tally === null) {
      const columns = gameDataColumns(csvFields(line));
      if (typeof columns === "string") {
        throw new Error(`17Lands game data has changed shape: ${columns}`);
      }
      tally = newTally(columns);
      continue;
    }
    tallyGame(tally, csvFields(line));
  }
  if (tally === null) throw new Error("17Lands game data file is empty");
  return cardTotals(tally);
}

export function httpSeventeenLandsGateway(fetchFn: Fetch): SeventeenLandsGateway {
  return {
    async gameInHandTotals(expansion, format) {
      const url = gameDataUrl(expansion, format);
      const response = await fetchFn(url);
      if (response.status === 404) return null;
      if (!response.ok || response.body === null) throw new HttpError(url, response.status);
      const lines = createInterface({
        input: Readable.fromWeb(response.body as unknown as WebReadableStream).pipe(createGunzip()),
        crlfDelay: Infinity,
      });
      return totalsFromLines(lines);
    },
  };
}
