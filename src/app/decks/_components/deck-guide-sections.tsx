"use client";
import { Fragment } from "react";
import { NamePreview } from "@/app/_components/card-preview";
import { GUIDE_ROLE_LABELS, type GuideCardEntry, type GuideSection } from "@/modules/decks/client";
import { assertNever } from "@/shared/kernel";
import { COLORS, curveSlotLabel, TAGS } from "@/shared/mtg";
import { ManaText } from "@/ui/mtg/mana";
import { PrimerBlocksView, type GuideCardPreviewHandler } from "./deck-guide-primer";

// Renders each section of a printable Deck Guide (design doc 79).

function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function CardRow(props: {
  entry: GuideCardEntry;
  cardPreview?: GuideCardPreviewHandler;
  showOracleText?: boolean;
  showCardNotes?: boolean;
}) {
  const { entry, cardPreview, showOracleText = true, showCardNotes = true } = props;
  const previewItem = cardPreview?.byName[entry.name.toLowerCase()];
  return (
    <li
      id={entry.anchorId}
      className="border-border-subtle flex break-inside-avoid flex-col border-b py-0.5 text-xs last:border-b-0"
    >
      <div className="flex items-baseline justify-between gap-2">
        <div className="flex min-w-0 items-baseline gap-1.5">
          <span className="text-muted w-5 shrink-0 tabular-nums">{entry.quantity}x</span>
          {previewItem !== undefined && cardPreview !== undefined ? (
            <NamePreview
              printing={previewItem.printing}
              name={entry.name}
              deckContext={previewItem.deckContext ?? (entry.note ? { note: entry.note } : null)}
              onSelect={() => cardPreview.onSelectName(entry.name)}
              className="min-w-0 font-medium print:no-underline"
            />
          ) : (
            <span className="font-medium">{entry.name}</span>
          )}
        </div>
        {entry.manaCost !== "" ? (
          <span className="shrink-0">
            <ManaText text={entry.manaCost} />
          </span>
        ) : entry.producedMana.length > 0 ? (
          <span title="Produces mana" className="inline-flex shrink-0 items-center gap-0.5">
            <span className="text-muted text-[10px]" aria-hidden="true">
              →
            </span>
            <ManaText text={entry.producedMana.map((color) => `{${color}}`).join("")} />
          </span>
        ) : null}
      </div>
      {showOracleText && entry.oracleText !== null && (
        <p className="text-muted pl-6 text-[11px] leading-snug">
          <span className="font-medium">
            {entry.typeLine}
            {entry.printedStats !== null ? ` (${entry.printedStats})` : ""}
          </span>
          {" — "}
          <ManaText text={entry.oracleText.replace(/\s*\n\s*/g, " · ")} />
        </p>
      )}
      {showCardNotes && entry.note !== null && (
        <p className="text-muted pl-6 text-[11px] leading-tight italic">
          <ManaText text={entry.note} />
        </p>
      )}
    </li>
  );
}

function renderSectionBody(
  section: GuideSection,
  cardAnchors: Readonly<Record<string, string>>,
  cardPreview?: GuideCardPreviewHandler,
  rowVisibility?: Readonly<{ showOracleText: boolean; showCardNotes: boolean }>,
) {
  switch (section.kind) {
    case "plan":
      return (
        <div className="flex flex-col gap-3 text-sm">
          {section.plan !== null && (
            <p className="leading-relaxed">
              <ManaText text={section.plan} />
            </p>
          )}
          {section.winCons.length > 0 && (
            <div>
              <h3 className="mb-1 font-semibold">Win Conditions</h3>
              <ul className="list-disc space-y-1 pl-5">
                {section.winCons.map((item, index) => (
                  <li key={index}>
                    <ManaText text={item} />
                  </li>
                ))}
              </ul>
            </div>
          )}
          {section.keyCards.length > 0 && (
            <div>
              <h3 className="mb-1 font-semibold">Key Cards</h3>
              <ul className="list-disc space-y-1 pl-5">
                {section.keyCards.map((item, index) => {
                  const key = item.cardName.toLowerCase();
                  const previewItem = cardPreview?.byName[key];
                  const anchor = cardAnchors[key];
                  return (
                    <li key={index} className="break-inside-avoid">
                      {previewItem !== undefined && cardPreview !== undefined ? (
                        <NamePreview
                          printing={previewItem.printing}
                          name={item.cardName}
                          deckContext={previewItem.deckContext}
                          onSelect={() => cardPreview.onSelectName(item.cardName)}
                          className="inline font-semibold underline decoration-dotted underline-offset-2 print:no-underline"
                        />
                      ) : anchor !== undefined ? (
                        <a href={`#${anchor}`} className="font-semibold underline">
                          {item.cardName}
                        </a>
                      ) : (
                        <strong>{item.cardName}</strong>
                      )}
                      {item.reason !== "" && (
                        <>
                          {" — "}
                          <ManaText text={item.reason} />
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {section.mulligan !== null && (
            <div>
              <h3 className="mb-1 font-semibold">Mulligan Guide</h3>
              <p className="leading-relaxed">
                <ManaText text={section.mulligan} />
              </p>
            </div>
          )}
          {section.pilotNotes !== null && (
            <div>
              <h3 className="mb-1 font-semibold">Pilot Notes</h3>
              <p className="leading-relaxed">
                <ManaText text={section.pilotNotes} />
              </p>
            </div>
          )}
        </div>
      );
    case "primer":
      return (
        <PrimerBlocksView
          blocks={section.blocks}
          headingIds={section.headingIds}
          cardAnchors={cardAnchors}
          cardPreview={cardPreview}
        />
      );
    case "combos":
      return (
        <div className="flex flex-col gap-3 text-sm">
          {section.declared.length > 0 && (
            <div>
              <h3 className="mb-1 font-semibold">Declared Combos</h3>
              <ul className="list-disc space-y-1 pl-5">
                {section.declared.map((combo, index) => (
                  <li key={index}>
                    <ManaText text={combo} />
                  </li>
                ))}
              </ul>
            </div>
          )}
          {section.detected.length > 0 && (
            <div>
              <h3 className="mb-1 font-semibold">Detected Two-Card Combos</h3>
              <ul className="list-disc space-y-1 pl-5">
                {section.detected.map((combo) => (
                  <li key={combo.id} className="break-inside-avoid">
                    <strong>
                      {combo.cards.map((cardName, cardIndex) => {
                        const previewItem = cardPreview?.byName[cardName.toLowerCase()];
                        return (
                          <Fragment key={`${combo.id}-${cardName}`}>
                            {cardIndex > 0 && " + "}
                            {previewItem !== undefined && cardPreview !== undefined ? (
                              <NamePreview
                                printing={previewItem.printing}
                                name={cardName}
                                deckContext={previewItem.deckContext}
                                onSelect={() => cardPreview.onSelectName(cardName)}
                                className="inline font-semibold underline decoration-dotted underline-offset-2 print:no-underline"
                              />
                            ) : (
                              cardName
                            )}
                          </Fragment>
                        );
                      })}
                    </strong>
                    {combo.produces.length > 0 && (
                      <>
                        {" — "}
                        <ManaText text={combo.produces.join(", ")} />
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      );
    case "deckList":
      return (
        <div className="columns-1 gap-x-6 md:columns-2 print:columns-2">
          {section.commanders.length > 0 && (
            <div className="mb-3 break-inside-avoid">
              <h3 className="border-border-subtle mb-1 border-b pb-0.5 text-xs font-semibold">
                Commander ({section.commanders.length})
              </h3>
              <ul>
                {section.commanders.map((commander) => (
                  <CardRow
                    key={commander.anchorId}
                    entry={commander}
                    cardPreview={cardPreview}
                    showOracleText={rowVisibility?.showOracleText}
                    showCardNotes={rowVisibility?.showCardNotes}
                  />
                ))}
              </ul>
            </div>
          )}
          {section.groups.map((group) => (
            <div key={group.id} className="mb-3 break-inside-avoid">
              <h3
                id={group.id}
                className="border-border-subtle mb-1 border-b pb-0.5 text-xs font-semibold"
              >
                {group.title} ({group.cardCount})
              </h3>
              <ul>
                {group.lines.map((entry) => (
                  <CardRow
                    key={`${group.id}-${entry.anchorId}`}
                    entry={entry}
                    cardPreview={cardPreview}
                    showOracleText={rowVisibility?.showOracleText}
                    showCardNotes={rowVisibility?.showCardNotes}
                  />
                ))}
              </ul>
            </div>
          ))}
        </div>
      );
    case "stats": {
      const { stats, odds } = section;
      const activeColors = COLORS.filter(
        (color) => stats.pips[color] > 0 || stats.sources[color] > 0,
      );
      const activeRoles = TAGS.filter((tag) => stats.tags[tag] > 0);
      return (
        <div className="flex flex-col gap-4 text-sm">
          <p>
            <strong>Cards:</strong> {stats.cardCount}
            {stats.sideboardCount > 0 ? ` (+${stats.sideboardCount} sideboard)` : ""} ·{" "}
            <strong>Lands:</strong> {stats.lands} · <strong>Non-land mana:</strong>{" "}
            {stats.otherManaSources} · <strong>Avg MV:</strong> {stats.averageManaValue.toFixed(2)}
          </p>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <h3 className="mb-1 font-semibold">Mana Curve</h3>
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-border-subtle border-b text-left">
                    <th className="py-1">MV</th>
                    <th className="py-1 text-right">Spells</th>
                    <th className="py-1 text-right">Creatures</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.curve.map((count, slot) => (
                    <tr key={slot} className="border-border-subtle border-b last:border-b-0">
                      <td className="py-1">{curveSlotLabel(slot)}</td>
                      <td className="py-1 text-right tabular-nums">{count}</td>
                      <td className="py-1 text-right tabular-nums">
                        {stats.creatureCurve[slot] ?? 0}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {activeColors.length > 0 && (
              <div>
                <h3 className="mb-1 font-semibold">Color Balance</h3>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-border-subtle border-b text-left">
                      <th className="py-1">Color</th>
                      <th className="py-1 text-right">Pips</th>
                      <th className="py-1 text-right">Sources</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeColors.map((color) => (
                      <tr key={color} className="border-border-subtle border-b last:border-b-0">
                        <td className="py-1">
                          <ManaText text={`{${color}}`} />
                        </td>
                        <td className="py-1 text-right tabular-nums">{stats.pips[color]}</td>
                        <td className="py-1 text-right tabular-nums">{stats.sources[color]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {activeRoles.length > 0 && (
              <div>
                <h3 className="mb-1 font-semibold">Roles</h3>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-border-subtle border-b text-left">
                      <th className="py-1">Role</th>
                      <th className="py-1 text-right">Cards</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeRoles.map((tag) => (
                      <tr key={tag} className="border-border-subtle border-b last:border-b-0">
                        <td className="py-1">{GUIDE_ROLE_LABELS[tag]}</td>
                        <td className="py-1 text-right tabular-nums">{stats.tags[tag]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          {odds !== null && (
            <div>
              <h3 className="mb-1 font-semibold">Opening Hand Odds</h3>
              <ul className="list-disc space-y-1 pl-5">
                <li>
                  <strong>2–5 lands (playable opener):</strong>{" "}
                  {percent(odds.opening.playableLands)} (
                  {percent(odds.opening.playableAfterFirstMulligan)} after 1st mulligan)
                </li>
                <li>
                  <strong>At least 1 early ramp spell:</strong>{" "}
                  {percent(odds.opening.atLeastOneEarlyRamp)}
                </li>
                <li>
                  <strong>2+ lands &amp; early ramp by turn 3:</strong>{" "}
                  {percent(odds.rampByTurn3.twoLandsAndEarlyRamp)}
                </li>
              </ul>
            </div>
          )}
        </div>
      );
    }
    case "tokens":
      return (
        <ul className="list-disc space-y-1 pl-5 text-sm">
          {section.tokens.map((token) => (
            <li key={token.oracleId}>
              <strong>{token.name}</strong>
              {token.madeBy.length > 0 && ` — made by ${token.madeBy.join(", ")}`}
            </li>
          ))}
        </ul>
      );
    case "avoid":
      return (
        <ul className="list-disc space-y-1 pl-5 text-sm">
          {section.items.map((item, index) => (
            <li key={index}>
              <strong>{item.cardName}</strong>
              {item.reason !== "" && (
                <>
                  {" — "}
                  <ManaText text={item.reason} />
                </>
              )}
            </li>
          ))}
        </ul>
      );
    default:
      return assertNever(section);
  }
}

export function GuideSectionView(props: {
  section: GuideSection;
  cardAnchors: Readonly<Record<string, string>>;
  cardPreview?: GuideCardPreviewHandler;
  showOracleText?: boolean;
  showCardNotes?: boolean;
}) {
  return (
    <section className="flex flex-col gap-3">
      <h2
        id={props.section.id}
        className="border-border-subtle break-after-avoid border-b pb-1 text-lg font-semibold"
      >
        {props.section.title}
      </h2>
      {renderSectionBody(props.section, props.cardAnchors, props.cardPreview, {
        showOracleText: props.showOracleText ?? true,
        showCardNotes: props.showCardNotes ?? true,
      })}
    </section>
  );
}
