import type { DraftSeen, DraftView, WinstonSeen } from "@/modules/drafts";
import { Card } from "@/ui/card";
import { SubmitButton } from "@/ui/form";
import { CardImage } from "@/ui/mtg/card-image";
import { winstonPassAction, winstonTakeAction } from "../../actions";
import type { Names } from "./conspiracy";
import { Countdown } from "./countdown";
import { basicCount, Picks, refKey } from "./pool-view";
import { Table } from "./table";

/** Winston draft live table: stack count, 3 piles, and Take / Pass controls for the active seat. */
export function WinstonDrafting(props: {
  view: DraftView;
  seen: DraftSeen;
  winston: WinstonSeen;
  names: Names;
  serverNow: string;
}) {
  const { view, seen, winston, names } = props;
  const you = seen.you;
  const mySeat = view.seats.find((seat) => seat.isYou);
  const activeSeatName = names.seat(winston.activeSeat);
  const viewing = winston.viewing;

  return (
    <div className="flex flex-col gap-6">
      <Table view={view} seen={seen} names={names} serverNow={props.serverNow} />

      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h2 className="font-medium">Winston draft · {activeSeatName}&apos;s turn</h2>
          <span className="text-muted text-sm">
            {winston.stackCount} card{winston.stackCount === 1 ? "" : "s"} left in stack
          </span>
          {viewing !== null && mySeat?.deadline !== null && mySeat?.deadline !== undefined && (
            <Countdown
              key={`${mySeat.deadline}/${props.serverNow}`}
              deadline={mySeat.deadline}
              serverNow={props.serverNow}
              className="text-lg"
            />
          )}
        </div>

        <div className="grid grid-cols-3 gap-3">
          {winston.piles.map((count, index) => {
            const isViewing = viewing?.pileIndex === index;
            return (
              <Card
                key={index}
                padding="md"
                className={isViewing ? "ring-2 ring-sky-500" : undefined}
              >
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium">Pile {index + 1}</span>
                  <span className="text-muted">
                    {count} card{count === 1 ? "" : "s"}
                  </span>
                </div>
                {isViewing && (
                  <p className="mt-1 text-xs text-sky-700 dark:text-sky-300">Viewing now</p>
                )}
              </Card>
            );
          })}
        </div>

        {viewing !== null ? (
          <Card padding="lg" stack>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-medium">
                Pile {viewing.pileIndex + 1} ({viewing.cards.length} card
                {viewing.cards.length === 1 ? "" : "s"})
              </h3>
              <div className="flex flex-wrap gap-2">
                <form action={winstonTakeAction}>
                  <input type="hidden" name="draftId" value={view.id} />
                  <SubmitButton pendingText="Taking pile…">
                    Take Pile {viewing.pileIndex + 1}
                  </SubmitButton>
                </form>
                {viewing.canPass && (
                  <form action={winstonPassAction}>
                    <input type="hidden" name="draftId" value={view.id} />
                    <SubmitButton tone="secondary" pendingText="Passing…">
                      {viewing.pileIndex === 2
                        ? "Pass & take top of stack blind"
                        : `Pass Pile ${viewing.pileIndex + 1}`}
                    </SubmitButton>
                  </form>
                )}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 md:grid-cols-5">
              {viewing.cards.map((card) => {
                const printing = names.printings.get(card.printingId);
                return (
                  <div key={refKey(card)} className="flex flex-col gap-1 text-xs">
                    {printing?.hasImage ? (
                      <CardImage
                        src={`/api/images/${printing.id}/normal/front`}
                        alt={printing.name}
                        className="aspect-[5/7] w-full rounded"
                      />
                    ) : (
                      <span className="border-line rounded border p-2">
                        {names.printing(card.printingId)}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </Card>
        ) : (
          <p className="text-muted border-line rounded-md border border-dashed p-6 text-center text-sm">
            {you === null
              ? `You're watching. ${activeSeatName} is looking at a pile.`
              : `Waiting for ${activeSeatName} to take or pass a pile…`}
          </p>
        )}
      </section>

      {you !== null && <Picks cards={you.pool} printings={names.printings} />}
      {view.you !== null && view.you.basicsReceived.length > 0 && (
        <p className="text-muted text-xs">
          Basic lands aren&apos;t drafted: {basicCount(view.you)} from the packs were dealt to you
          and are in your collection.
        </p>
      )}
    </div>
  );
}
