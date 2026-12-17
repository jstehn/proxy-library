"use client";
import { NamePreview, type CardPreviewContext } from "@/app/_components/card-preview";
import type { PrintingCard } from "@/modules/catalog";
import type { PrimerBlock, PrimerInline } from "@/modules/decks/client";
import { assertNever } from "@/shared/kernel";
import { ManaText } from "@/ui/mtg/mana";

export type GuideCardPreviewItem = Readonly<{
  printing: PrintingCard;
  deckContext?: CardPreviewContext | null;
}>;

export type GuideCardPreviewHandler = Readonly<{
  byName: Readonly<Record<string, GuideCardPreviewItem>>;
  onSelectName: (name: string) => void;
}>;

function InlineRuns(props: {
  runs: readonly PrimerInline[];
  cardAnchors: Readonly<Record<string, string>>;
  cardPreview?: GuideCardPreviewHandler;
}) {
  return (
    <>
      {props.runs.map((run, index) => {
        switch (run.kind) {
          case "text":
            return <ManaText key={index} text={run.text} />;
          case "bold":
            return (
              <strong key={index}>
                <ManaText text={run.text} />
              </strong>
            );
          case "italic":
            return (
              <em key={index}>
                <ManaText text={run.text} />
              </em>
            );
          case "code":
            return (
              <code
                key={index}
                className="bg-surface-muted border-border-subtle rounded border px-1 py-0.5 font-mono text-[0.85em]"
              >
                {run.text}
              </code>
            );
          case "strike":
            return (
              <del key={index}>
                <ManaText text={run.text} />
              </del>
            );
          case "link":
            return (
              <a
                key={index}
                href={run.href}
                rel="noopener noreferrer"
                className="underline underline-offset-2"
              >
                {run.label}
              </a>
            );
          case "card": {
            const key = run.name.toLowerCase();
            const previewItem = props.cardPreview?.byName[key];
            if (previewItem !== undefined && props.cardPreview !== undefined) {
              return (
                <NamePreview
                  key={index}
                  printing={previewItem.printing}
                  name={run.name}
                  deckContext={previewItem.deckContext}
                  onSelect={() => props.cardPreview?.onSelectName(run.name)}
                  className="inline font-medium underline decoration-dotted underline-offset-2 print:no-underline"
                />
              );
            }
            const anchor = props.cardAnchors[key];
            return anchor !== undefined ? (
              <a key={index} href={`#${anchor}`} className="font-medium underline">
                {run.name}
              </a>
            ) : (
              <span key={index} className="font-medium">
                {run.name}
              </span>
            );
          }
          default:
            return assertNever(run);
        }
      })}
    </>
  );
}

export function PrimerBlocksView(props: {
  blocks: readonly PrimerBlock[];
  headingIds: readonly string[];
  cardAnchors: Readonly<Record<string, string>>;
  cardPreview?: GuideCardPreviewHandler;
}) {
  const headingIdByBlockIndex = new Map<number, string>();
  let nextHeading = 0;
  for (let index = 0; index < props.blocks.length; index += 1) {
    if (props.blocks[index]?.kind === "heading") {
      const id = props.headingIds[nextHeading];
      if (id !== undefined) headingIdByBlockIndex.set(index, id);
      nextHeading += 1;
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {props.blocks.map((block, index) => {
        switch (block.kind) {
          case "heading": {
            const id = headingIdByBlockIndex.get(index);
            return block.level <= 2 ? (
              <h3 key={index} id={id} className="mt-1.5 text-sm font-semibold">
                <InlineRuns
                  runs={block.content}
                  cardAnchors={props.cardAnchors}
                  cardPreview={props.cardPreview}
                />
              </h3>
            ) : (
              <h4 key={index} id={id} className="mt-1 text-xs font-semibold">
                <InlineRuns
                  runs={block.content}
                  cardAnchors={props.cardAnchors}
                  cardPreview={props.cardPreview}
                />
              </h4>
            );
          }
          case "paragraph":
            return (
              <p key={index} className="text-sm leading-snug">
                <InlineRuns
                  runs={block.content}
                  cardAnchors={props.cardAnchors}
                  cardPreview={props.cardPreview}
                />
              </p>
            );
          case "list":
            return block.ordered ? (
              <ol key={index} className="list-decimal space-y-0.5 pl-5 text-sm leading-snug">
                {block.items.map((item, itemIndex) => (
                  <li key={itemIndex}>
                    <InlineRuns
                      runs={item}
                      cardAnchors={props.cardAnchors}
                      cardPreview={props.cardPreview}
                    />
                  </li>
                ))}
              </ol>
            ) : (
              <ul key={index} className="list-disc space-y-0.5 pl-5 text-sm leading-snug">
                {block.items.map((item, itemIndex) => (
                  <li key={itemIndex}>
                    <InlineRuns
                      runs={item}
                      cardAnchors={props.cardAnchors}
                      cardPreview={props.cardPreview}
                    />
                  </li>
                ))}
              </ul>
            );
          case "codeBlock":
            return (
              <pre
                key={index}
                className="bg-surface-muted border-border-subtle overflow-x-auto rounded border p-2.5 font-mono text-xs"
              >
                <code>{block.code}</code>
              </pre>
            );
          case "blockquote":
            return (
              <blockquote
                key={index}
                className="border-border-subtle text-muted border-l-2 pl-3 text-sm leading-snug"
              >
                <p>
                  <InlineRuns
                    runs={block.content}
                    cardAnchors={props.cardAnchors}
                    cardPreview={props.cardPreview}
                  />
                </p>
              </blockquote>
            );
          case "rule":
            return <hr key={index} className="border-border-subtle my-1" />;
          default:
            return assertNever(block);
        }
      })}
    </div>
  );
}
