import { ImageResponse } from "next/og";
import { PrintingId } from "@/modules/catalog";
import { readPage } from "@/server/page-instance";
import { COLORS, type ManaColor } from "@/shared/mtg";
import { FORMAT_LABELS } from "../../decks/labels";

export const alt = "Shared deck on Proxy Library";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const MANA_PIP_STYLES: Readonly<Record<ManaColor, Readonly<{ bg: string; fg: string }>>> = {
  W: { bg: "#f8f5e4", fg: "#2a2417" },
  U: { bg: "#0e68ab", fg: "#ffffff" },
  B: { bg: "#2b252c", fg: "#e5e0e8" },
  R: { bg: "#d32f2f", fg: "#ffffff" },
  G: { bg: "#1b7a43", fg: "#ffffff" },
};

async function loadCardDataUrl(printingId: string): Promise<string | null> {
  try {
    const { capabilities } = await readPage({ allowVisitors: true });
    const image = await capabilities.catalog.imageFor({
      printingId: PrintingId.of(printingId),
      size: "normal",
      face: "front",
    });
    if (!image.ok) return null;
    const base64 = Buffer.from(
      image.value.buffer,
      image.value.byteOffset,
      image.value.byteLength,
    ).toString("base64");
    return `data:image/jpeg;base64,${base64}`;
  } catch {
    return null;
  }
}

export default async function OpenGraphImage(props: { params: Promise<{ token: string }> }) {
  const { token } = await props.params;
  const { reads } = await readPage({ allowVisitors: true });
  const found = await reads.decks.publicDeck(token);

  if (found === null) {
    return new ImageResponse(
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          alignItems: "center",
          background: "linear-gradient(135deg, #0f172a 0%, #1e293b 100%)",
          color: "#f8fafc",
          fontFamily: "sans-serif",
          padding: 64,
        }}
      >
        <div style={{ fontSize: 24, letterSpacing: 4, color: "#94a3b8", marginBottom: 16 }}>
          PROXY LIBRARY
        </div>
        <div style={{ fontSize: 52, fontWeight: 700 }}>Deck not found</div>
      </div>,
      { ...size },
    );
  }

  const { view, ownerName } = found;
  const { deck, lines } = view;
  const commanders = lines.filter((line) => line.board === "commander");
  const featured = (commanders.length > 0 ? commanders : lines.slice(0, 1)).slice(0, 2);
  const featuredArt = (
    await Promise.all(featured.map((line) => loadCardDataUrl(line.printingId)))
  ).filter((url): url is string => url !== null);

  const colorSet = new Set<ManaColor>();
  const colorSources =
    commanders.length > 0 ? commanders : lines.filter((line) => line.board !== "maybe");
  for (const line of colorSources) {
    const identity = view.rules[line.oracleId]?.colorIdentity ?? [];
    for (const color of identity) {
      if ((COLORS as readonly string[]).includes(color)) colorSet.add(color as ManaColor);
    }
  }
  const deckColors = COLORS.filter((color) => colorSet.has(color));
  const cardCount = lines
    .filter((line) => line.board === "commander" || line.board === "main")
    .reduce((sum, line) => sum + line.quantity, 0);

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        background: "linear-gradient(135deg, #0f172a 0%, #1e293b 55%, #111827 100%)",
        color: "#f8fafc",
        fontFamily: "sans-serif",
        padding: "56px 64px",
        gap: 48,
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          flex: 1,
          height: "100%",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            <span
              style={{
                fontSize: 20,
                fontWeight: 700,
                letterSpacing: 3,
                color: "#94a3b8",
              }}
            >
              PROXY LIBRARY
            </span>
            <span
              style={{
                display: "flex",
                fontSize: 18,
                color: "#e2e8f0",
                background: "rgba(148, 163, 184, 0.2)",
                padding: "4px 14px",
                borderRadius: 999,
              }}
            >
              {`${FORMAT_LABELS[deck.format]} · ${cardCount} cards`}
            </span>
          </div>

          <div
            style={{
              fontSize: deck.name.length > 34 ? 46 : 56,
              fontWeight: 800,
              lineHeight: 1.1,
              color: "#ffffff",
            }}
          >
            {deck.name}
          </div>

          {commanders.length > 0 && (
            <div style={{ fontSize: 26, color: "#cbd5e1", lineHeight: 1.3 }}>
              {commanders.map((line) => line.name).join(" & ")}
            </div>
          )}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {deckColors.length > 0 && (
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              {deckColors.map((color) => {
                const pip = MANA_PIP_STYLES[color];
                return (
                  <div
                    key={color}
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: 999,
                      background: pip.bg,
                      color: pip.fg,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: 22,
                      fontWeight: 800,
                      border: "2px solid rgba(255,255,255,0.25)",
                    }}
                  >
                    {color}
                  </div>
                );
              })}
            </div>
          )}
          <div style={{ display: "flex", fontSize: 22, color: "#94a3b8" }}>
            {`Shared by ${ownerName}`}
          </div>
        </div>
      </div>

      {featuredArt.length > 0 && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
          }}
        >
          {featuredArt.map((src, index) => (
            // eslint-disable-next-line no-restricted-syntax -- Satori ImageResponse requires raw <img>
            <img
              key={index}
              src={src}
              alt=""
              width={featuredArt.length > 1 ? 260 : 330}
              height={featuredArt.length > 1 ? 362 : 460}
              style={{
                borderRadius: 16,
                boxShadow: "0 24px 48px rgba(0, 0, 0, 0.55)",
                marginLeft: index > 0 ? -48 : 0,
                border: "2px solid rgba(255, 255, 255, 0.16)",
              }}
            />
          ))}
        </div>
      )}
    </div>,
    { ...size },
  );
}
