"use client";
import { NamePreview } from "@/app/_components/card-preview";
import { useCardPreviewGroup } from "@/app/_components/card-preview-group";
import type { PrintingCard } from "@/modules/catalog";

export type PreconCommanderLinksProps = Readonly<{
  /** Shown when the product uses an official box photo instead of the face commander card. */
  faceCommander?: PrintingCard;
  altCommanders: readonly PrintingCard[];
}>;

/**
 * Compact hoverable and clickable commander links beneath a Commander deck preview. Hovering shows
 * the card image; clicking opens the shared CardPreviewGroup modal carousel.
 */
export function PreconCommanderLinks(props: PreconCommanderLinksProps) {
  const { faceCommander, altCommanders } = props;
  const previewGroup = useCardPreviewGroup();

  if (faceCommander === undefined && altCommanders.length === 0) {
    return null;
  }

  return (
    <div className="text-muted flex flex-col gap-0.5 text-xs leading-snug">
      {faceCommander !== undefined && (
        <div className="flex min-w-0 items-baseline gap-1">
          <span className="shrink-0">Commander:</span>
          <NamePreview
            printing={faceCommander}
            name={faceCommander.name}
            onSelect={previewGroup ? () => previewGroup.openCard(faceCommander.id) : undefined}
            className="text-foreground cursor-pointer font-medium"
          />
        </div>
      )}
      {altCommanders.length > 0 && (
        <div className="flex flex-wrap items-baseline gap-x-1 gap-y-0.5">
          <span className="shrink-0">Alt:</span>
          {altCommanders.map((altCommander, index) => (
            <span key={altCommander.id} className="inline-flex min-w-0 items-baseline">
              <NamePreview
                printing={altCommander}
                name={altCommander.name}
                onSelect={previewGroup ? () => previewGroup.openCard(altCommander.id) : undefined}
                className="text-foreground max-w-full cursor-pointer"
              />
              {index < altCommanders.length - 1 && <span>,</span>}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
