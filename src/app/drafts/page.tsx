import Link from "next/link";
import {
  DEFAULT_GRACE_BUDGET_SECONDS,
  DEFAULT_PICK_SECONDS,
  MAX_SEATS,
  MIN_SEATS,
  type DraftSummary,
} from "@/modules/drafts";
import { readPage } from "@/server/page-instance";
import { Cents } from "@/shared/kernel";
import { Alert, SubmitButton } from "@/ui/form";
import { LocalTime } from "@/ui/local-time";
import { KeyruneStylesheet, SetSymbol } from "@/ui/mtg/set-symbol";
import { createCubeDraftAction, createDraftAction, joinDraftAction } from "./actions";
import { boosterLabel, graceBudgetLabel, styleLabel, timerLabel } from "./labels";
import { Select } from "@/ui/field";
import { Card } from "@/ui/card";
import { Page } from "@/ui/page";
import { EmptyState } from "@/ui/empty-state";
import { buttonClass } from "@/ui/button";

const TIMER_CHOICES = [30, 45, 60, 90, 120, 180, 300];
const GRACE_CHOICES = [0, 60, 180, 300, 600, 900, 1800];

function StatusBadge(props: { status: DraftSummary["status"] }) {
  const style =
    props.status === "lobby"
      ? "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200"
      : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200";
  return (
    <span className={`rounded px-2 py-0.5 text-xs font-medium ${style}`}>
      {props.status === "lobby" ? "waiting for players" : "drafting"}
    </span>
  );
}

/** The seats and pick-timer fields both host forms share. */
function SeatsAndTimer() {
  return (
    <>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">Players, at most</span>
        <Select name="maxSeats" defaultValue={MAX_SEATS}>
          {Array.from({ length: MAX_SEATS - MIN_SEATS + 1 }, (_, index) => {
            const seats = MIN_SEATS + index;
            return (
              <option key={seats} value={seats}>
                {seats}
              </option>
            );
          })}
        </Select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">Pick timer</span>
        <Select name="secondsPerPick" defaultValue={DEFAULT_PICK_SECONDS}>
          {TIMER_CHOICES.map((seconds) => (
            <option key={seconds} value={seconds}>
              {timerLabel(seconds)}
            </option>
          ))}
          <option value="off">{timerLabel(null)}</option>
        </Select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">Away grace budget</span>
        <Select name="graceBudgetSeconds" defaultValue={DEFAULT_GRACE_BUDGET_SECONDS}>
          {GRACE_CHOICES.map((seconds) => (
            <option key={seconds} value={seconds}>
              {graceBudgetLabel(seconds)}
            </option>
          ))}
        </Select>
      </label>
      <label className="flex items-center gap-2 self-end pb-2 text-sm">
        <input type="checkbox" name="shrinkingTimer" />
        <span>Shrinking pick timer</span>
      </label>
    </>
  );
}

function DraftRow(props: { draft: DraftSummary; canJoin: boolean }) {
  const { draft } = props;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3">
      <SetSymbol keyruneCode={draft.keyruneCode} className="text-xl" />
      <Link href={`/drafts/${draft.id}`} className="font-medium underline">
        {draft.setName} {styleLabel(draft.style)}
      </Link>
      <StatusBadge status={draft.status} />
      <span className="text-muted text-sm">
        hosted by {draft.hostName} · {draft.seats}/{draft.maxSeats} players ·{" "}
        {draft.entryFee > 0 ? Cents.format(draft.entryFee) : "free"} ·{" "}
        {timerLabel(draft.secondsPerPick, draft.shrinkingTimer)}
      </span>
      <span className="flex-1" />
      {draft.youAreSeated ? (
        <Link href={`/drafts/${draft.id}`} className={buttonClass()}>
          {draft.status === "lobby" ? "Open your lobby" : "Back to your draft"}
        </Link>
      ) : (
        props.canJoin &&
        draft.status === "lobby" &&
        draft.seats < draft.maxSeats && (
          <form action={joinDraftAction}>
            <input type="hidden" name="draftId" value={draft.id} />
            <SubmitButton pendingText="Joining…">
              Join for {Cents.format(draft.entryFee)}
            </SubmitButton>
          </form>
        )
      )}
    </li>
  );
}

export default async function DraftsPage(props: PageProps<"/drafts">) {
  const { actor, reads } = await readPage();
  const [overview, boosters, prices, cubes, unopened] = await Promise.all([
    reads.drafts.overview(actor),
    reads.drafts.boosters(),
    reads.store.packMsrps(),
    reads.drafts.cubeChoices(actor),
    reads.inventory.unopenedItems(actor),
  ]);
  const error = (await props.searchParams).error;
  const seatedSomewhere = overview.open.some((draft) => draft.youAreSeated);
  const ownedPacksByKey = new Map<string, number>();
  for (const group of unopened) {
    if (group.contentKind !== "pack" || group.setCode === null || group.boosterType === null)
      continue;
    const key = `${group.setCode}/${group.boosterType}`;
    ownedPacksByKey.set(key, (ownedPacksByKey.get(key) ?? 0) + group.itemIds.length);
  }
  const hasOwnedPacks = ownedPacksByKey.size > 0;
  const choices = boosters.flatMap((booster) => {
    const price = prices.get(`${booster.setCode}/${booster.boosterType}`);
    const owned = ownedPacksByKey.get(`${booster.setCode}/${booster.boosterType}`) ?? 0;
    return price === undefined ? [] : [{ ...booster, packPrice: Cents.of(price), owned }];
  });

  return (
    <Page spacing="roomy">
      <KeyruneStylesheet />
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Drafts</h1>
        <p className="text-muted text-sm">
          Draft live with the playgroup: everyone opens a pack, takes a card and passes the rest,
          for three packs. Or play Sealed: everyone opens six packs and builds from those, alone or
          together. The entry fee is the price of the packs, and every card you take is yours. When
          it ends, your deck is waiting in{" "}
          <Link href="/decks?show=drafts" className="underline">
            Decks
          </Link>
          .
        </p>
      </header>
      {typeof error === "string" && <Alert tone="error">{error}</Alert>}

      <section className="flex flex-col gap-2">
        <h2 className="font-medium">Open tables</h2>
        {overview.open.length === 0 ? (
          <EmptyState>No drafts right now. Host one below.</EmptyState>
        ) : (
          <ul className="divide-border-subtle flex flex-col divide-y">
            {overview.open.map((draft) => (
              <DraftRow key={draft.id} draft={draft} canJoin={!seatedSomewhere} />
            ))}
          </ul>
        )}
      </section>

      {!seatedSomewhere && (
        <Card as="section" padding="lg" stack>
          <h2 className="font-medium">Host a draft or Sealed</h2>
          {choices.length === 0 ? (
            <p className="text-muted text-sm">
              No set with a draft booster is enabled and priced. An admin can enable one.
            </p>
          ) : (
            <form action={createDraftAction} className="flex flex-col gap-3">
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium">Set</span>
                <Select name="booster" required>
                  {choices.map((choice) => (
                    <option
                      key={`${choice.setCode}/${choice.boosterType}`}
                      value={`${choice.setCode}/${choice.boosterType}`}
                    >
                      {choice.setName} ({boosterLabel(choice.boosterType)}):{" "}
                      {Cents.format(choice.packPrice)} a pack
                      {choice.owned > 0 ? ` · you own ${choice.owned}` : ""}
                    </option>
                  ))}
                </Select>
              </label>
              <div className="flex flex-wrap gap-4">
                <label className="flex flex-col gap-1 text-sm">
                  <span className="font-medium">Format</span>
                  <Select name="style" defaultValue="booster">
                    <option value="booster">Booster draft: 3 packs each</option>
                    <option value="rochester">Rochester draft: 3 packs each, face-up snake</option>
                    <option value="winston">Winston draft: 2 players, 6 packs, 3 piles</option>
                    <option value="sealed">Sealed: 6 packs each, no picking</option>
                  </Select>
                </label>
                <SeatsAndTimer />
              </div>
              {hasOwnedPacks && (
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="useOwnPacks" />
                  <span>Use my unopened packs instead of paying the entry fee</span>
                </label>
              )}
              <p className="text-muted text-xs">
                You pay the entry fee (or reserve your unopened packs) now and get them back if you
                close the lobby before it starts. When the timer runs out, the app picks for you.
                Winston draft is always 2 players; Sealed needs no timer and can start with just
                you.
              </p>
              <div>
                <SubmitButton pendingText="Opening the lobby…">Host and pay the fee</SubmitButton>
              </div>
            </form>
          )}
        </Card>
      )}

      {!seatedSomewhere && (
        <Card as="section" padding="lg" stack>
          <h2 className="font-medium">Host a cube draft</h2>
          {cubes.length === 0 ? (
            <p className="text-muted text-sm">
              A cube draft deals its packs from one of your decks. Make a deck of at least 90 cards
              that aren&apos;t basic lands (45 a player) and it shows up here.
            </p>
          ) : (
            <form action={createCubeDraftAction} className="flex flex-col gap-3">
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium">Cube</span>
                <Select name="deckId" required>
                  {cubes.map((cube) => (
                    <option key={cube.deckId} value={cube.deckId}>
                      {cube.name}: {cube.cards} cards, up to {cube.seats} players
                    </option>
                  ))}
                </Select>
              </label>
              <div className="flex flex-wrap gap-4">
                <SeatsAndTimer />
              </div>
              <p className="text-muted text-xs">
                A practice draft: free, three 15-card packs each, dealt from your deck. Nobody keeps
                the cards they pick; everyone gets a deck of their picks to print as proxies.
              </p>
              <div>
                <SubmitButton pendingText="Opening the lobby…">Host the cube draft</SubmitButton>
              </div>
            </form>
          )}
        </Card>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="font-medium">Your finished drafts</h2>
        {overview.finished.length === 0 ? (
          <EmptyState>None yet.</EmptyState>
        ) : (
          <ul className="divide-border-subtle flex flex-col divide-y">
            {overview.finished.map((draft) => (
              <li key={draft.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <SetSymbol keyruneCode={draft.keyruneCode} className="text-lg" />
                <Link href={`/drafts/${draft.id}`} className="underline">
                  {draft.setName}
                </Link>
                <span className="text-muted text-sm">{draft.seats} players</span>
                {draft.deckId !== null && (
                  <Link href={`/decks/${draft.deckId}`} className="text-sm underline">
                    your deck
                  </Link>
                )}
                <span className="flex-1" />
                {draft.finishedAt !== null && (
                  <span className="text-muted text-xs">
                    <LocalTime iso={draft.finishedAt} />
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </Page>
  );
}
