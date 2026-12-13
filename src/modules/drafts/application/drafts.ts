import type { Actor } from "@/modules/accounts";
import { SetCode, type Color } from "@/modules/catalog";
import type { DeckId, TooManyDecks } from "@/modules/decks";
import {
  ItemId,
  openPackForDraft,
  releasePacksForDraft,
  reservePacksForDraft,
  type ReservePacksError,
} from "@/modules/inventory";
import { loadBooster, openBooster, openPack } from "@/modules/packs";
import { receive, spend, type InsufficientFunds } from "@/modules/wallet";
import { Cents, assertNever, err, ok, seededRng, type Result } from "@/shared/kernel";
import { peekAtPack, watchPlayer } from "../domain/actions";
import { abilityOf, type CardRef } from "../domain/abilities";
import { chooseAutoPick, isBasicLand, type FactsLookup } from "../domain/auto-pick";
import { dealBasics, takeOutBasics } from "../domain/basics";
import { acceptDeal, endDeals as endDealsNow, offerForDeal, revealForDeal } from "../domain/deals";
import {
  addBot as addBotSeat,
  CUBE_PACK_SIZE,
  DEFAULT_GRACE_BUDGET_SECONDS,
  cardAt,
  checkCanStart,
  checkGraceBudget,
  checkSeats,
  checkTimer,
  cubeSeatsFor,
  dealCube,
  isBot,
  joinDraft as joinTable,
  kickPlayer as kickLobbyPlayer,
  leaveDraft as leaveTable,
  newDraft,
  removeBot as removeBotSeat,
  seatOf,
  seatsInOrder,
  startDraft as startTable,
  type Draft,
  type DraftId,
  type NewDraft,
  type OpenedPack,
  type PackSource,
} from "../domain/draft";
import type {
  AbilityUnavailable,
  AlreadyInADraft,
  BoosterNotDraftable,
  BotNotFound,
  CannotKickHost,
  CardNoLongerOwned,
  CubeNotFound,
  CubeTooSmall,
  DraftFull,
  DraftNotFinished,
  DraftNotFound,
  DraftNotOpen,
  DraftNotRunning,
  GraceBudgetInvalid,
  LorePackUnavailable,
  NotAway,
  NotHost,
  NothingToAnswer,
  NothingToPick,
  NotSeated,
  OwnPacksInvalid,
  PriceUnavailable,
  SeatsInvalid,
  TimerInvalid,
  TooFewPlayers,
} from "../domain/errors";
import {
  passPile as passWinstonTablePile,
  startWinston,
  takePile as takeWinstonTablePile,
  type WinstonActionError,
} from "../domain/winston";
import {
  chooseColor as chooseTableColor,
  decideOnCard,
  draftStep,
  type AddedPack,
  type StepChoices,
  type StepContext,
  type StepError,
} from "../domain/steps";
import { DRAFT_STYLES, type DraftStyleName } from "../domain/style";
import {
  AWAY_AFTER_SECONDS,
  markPresence as markSeatPresence,
  pickForAway as pickForAwaySeat,
  runBots,
  runTimers as runTableTimers,
  type ChooseCard,
} from "../domain/timers";
import { visibleTo, type DraftSeen } from "../domain/visibility";
import type { DraftsDependencies, DraftsServices } from "./ports";
import { loadFacts, makeDeckFor, settle, tableName } from "./settle";

// Draft use cases (design docs 17 and 18). Each runs in one transaction that starts by locking
// the draft, so two actions at the same moment take turns (lock order: draft, wallets, cards,
// decks). Every change goes through the pure domain, then bots act, then `settle` saves it.

export type CreateDraftInput = Readonly<{
  maxSeats: number;
  /** null turns the pick timer off. */
  secondsPerPick: number | null;
  /** Host-set away grace budget in seconds (0 disables grace; default 300). */
  graceBudgetSeconds?: number;
  /** When true, pick timer shrinks as fewer cards remain in the pack. */
  shrinkingTimer?: boolean;
}> &
  (
    | Readonly<{
        /** Booster draft (default), Sealed, Rochester, or Winston. */
        style?: Exclude<DraftStyleName, "cube">;
        setCode: SetCode;
        boosterType: string;
        /** Optional unopened inventory pack ids for the host (BYOP). */
        packItemIds?: readonly ItemId[];
      }>
    /** A cube draft dealt from one of the host's decks (design doc 77). */
    | Readonly<{ style: "cube"; deckId: number }>
  );

/** Where a Lore Seeker's added pack comes from (design doc 18, decision 2). */
export type LorePackSource =
  | Readonly<{ source: "inventory"; itemId: number }>
  | Readonly<{ source: "buy"; setCode: string; boosterType: string }>;

/** The choices about the card being drafted, as a player sends them. */
export type PickChoices = Omit<StepChoices, "addPack"> & Readonly<{ addPack?: LorePackSource }>;

export type PickInput = Readonly<{
  draftId: DraftId;
  packNumber: number;
  /** A slot, or "random" while an Archdemon of Paliano is face up. */
  slot: number | "random";
  choices?: PickChoices;
}>;

export type DealAnswer =
  | Readonly<{ draftId: DraftId; step: "reveal"; card: CardRef | null }>
  | Readonly<{ draftId: DraftId; step: "offer"; card: CardRef | null }>
  | Readonly<{ draftId: DraftId; step: "accept"; offerSeat: number | null }>;

export type CreateDraftError =
  | CubeNotFound
  | CubeTooSmall
  | BoosterNotDraftable
  | PriceUnavailable
  | SeatsInvalid
  | TimerInvalid
  | GraceBudgetInvalid
  | OwnPacksInvalid
  | AlreadyInADraft
  | InsufficientFunds;
export type JoinDraftError =
  DraftNotFound | DraftNotOpen | DraftFull | AlreadyInADraft | OwnPacksInvalid | InsufficientFunds;
export type LeaveDraftError = DraftNotFound | NotSeated | DraftNotOpen;
export type StartDraftError =
  DraftNotFound | NotHost | DraftNotOpen | TooFewPlayers | BoosterNotDraftable | OwnPacksInvalid;
export type WinstonPickError = DraftNotFound | NotSeated | WinstonActionError | CardNoLongerOwned;
export type PickError =
  | DraftNotFound
  | NotSeated
  | StepError
  | LorePackUnavailable
  | InsufficientFunds
  | CardNoLongerOwned;
export type AnswerError =
  | DraftNotFound
  | NotSeated
  | DraftNotRunning
  | AbilityUnavailable
  | NothingToAnswer
  | LorePackUnavailable
  | InsufficientFunds
  | CardNoLongerOwned;
export type PickForAwayError =
  DraftNotFound | NotHost | DraftNotRunning | NotAway | NothingToPick | CardNoLongerOwned;
export type EndDealsError = DraftNotFound | NotHost | DraftNotRunning | CardNoLongerOwned;
export type MakeDraftDeckError = DraftNotFound | NotSeated | DraftNotFinished | TooManyDecks;
export type AddBotError = DraftNotFound | NotHost | DraftNotOpen | DraftFull | InsufficientFunds;
export type RemoveBotError = DraftNotFound | NotHost | DraftNotOpen | BotNotFound;
export type KickPlayerError = DraftNotFound | NotHost | DraftNotOpen | NotSeated | CannotKickHost;

type TimerFailure = Readonly<{
  draftId: DraftId;
  reason: string;
  error?: unknown;
}>;

export type TimerReport = Readonly<{
  drafts: number;
  autoPicks: number;
  extensions: number;
  failed?: readonly TimerFailure[];
}>;

const choosingWith =
  (facts: FactsLookup): ChooseCard =>
  (pack, pool) =>
    chooseAutoPick(pack, pool, facts);

/** Rule 1: one unfinished draft per player. */
async function checkNotInADraft(
  services: DraftsServices,
  actor: Actor,
): Promise<Result<void, AlreadyInADraft>> {
  const active = await services.drafts.activeDraftOf(actor.userId);
  return active === null ? ok() : err({ kind: "AlreadyInADraft", draftId: active });
}

async function chargeFee(
  services: DraftsServices,
  draft: Draft,
  actor: Actor,
  now: Date,
  forWhom = "",
): Promise<Result<unknown, InsufficientFunds>> {
  // A cube draft is free: there's nothing to pay.
  if (draft.entryFee <= 0) return ok(undefined);
  return spend(services, {
    userId: actor.userId,
    amount: draft.entryFee,
    kind: "draft_entry",
    note: `${await tableName(services, draft)}${forWhom}`,
    ref: `draft:${draft.id}`,
    now,
  });
}

export function makeDrafts(dependencies: DraftsDependencies) {
  const { unitOfWork, clock, seeds } = dependencies;

  /** Runs `work` on a locked draft; a missing draft is `DraftNotFound`. */
  function withDraft<T, E>(
    draftId: DraftId,
    work: (services: DraftsServices, draft: Draft, now: Date) => Promise<Result<T, E>>,
  ): Promise<Result<T, E | DraftNotFound>> {
    return unitOfWork.run<T, E | DraftNotFound>(async (services) => {
      const draft = await services.drafts.lock(draftId);
      if (draft === null) return err({ kind: "DraftNotFound" });
      return work(services, draft, clock.now());
    });
  }

  /** What the engine needs for this draft now: card facts, the time, a fresh seed. */
  async function contextFor(
    services: DraftsServices,
    draft: Draft,
    now: Date,
  ): Promise<StepContext> {
    return { now, cards: await loadFacts(services, draft), rng: seededRng(seeds.newSeed()) };
  }

  /** Bots act on anything that has reached them (rule 16), with facts for any new cards. */
  async function letBotsAct(services: DraftsServices, draft: Draft, now: Date): Promise<Draft> {
    const running = draft.status === "drafting" || draft.status === "dealing";
    if (!draft.seats.some(isBot) || !running) return draft;
    const context = await contextFor(services, draft, now);
    return runBots(draft, context, choosingWith(context.cards)).draft;
  }

  /** Bots act, then the change is saved with everything that goes with it. */
  async function save(
    services: DraftsServices,
    before: Draft,
    after: Draft,
    now: Date,
  ): Promise<Result<void, CardNoLongerOwned>> {
    return settle(services, before, await letBotsAct(services, after, now), now);
  }

  /**
   * Opens a Lore Seeker's added pack: one of the player's unopened packs, or one bought at the
   * store's price. Its basic lands are dealt out like the others (design doc 17, rule 15).
   */
  async function openLorePack(
    services: DraftsServices,
    actor: Actor,
    draft: Draft,
    request: LorePackSource,
    context: StepContext,
  ): Promise<Result<AddedPack, LorePackUnavailable | InsufficientFunds>> {
    const seed = seeds.newSeed();
    const unavailable = (reason: string) =>
      err<LorePackUnavailable>({ kind: "LorePackUnavailable", reason });
    let opened: OpenedPack;
    if (request.source === "inventory") {
      const pack = await openPackForDraft(services, {
        ownerId: actor.userId,
        itemId: ItemId.of(request.itemId),
        seed,
        now: context.now,
      });
      if (!pack.ok) return unavailable("that isn't an unopened booster pack of yours");
      opened = { seed, cards: pack.value.cards };
    } else {
      const setCode = SetCode.of(request.setCode);
      const price = await services.draftCatalog.packPrice(setCode, request.boosterType);
      if (price === null) return unavailable("the store has no price for that pack");
      const pack = await openBooster(services, {
        setCode,
        boosterType: request.boosterType,
        seed,
      });
      if (!pack.ok) return unavailable("that booster can't be opened");
      const paid = await spend(services, {
        userId: actor.userId,
        amount: price,
        kind: "draft_entry",
        note: `Lore Seeker pack: ${await services.draftCatalog.setName(setCode)}`,
        ref: `draft:${draft.id}`,
        now: context.now,
      });
      if (!paid.ok) return paid;
      opened = { seed, cards: pack.value.cards };
    }
    const facts = await services.draftCatalog.cardFacts(
      opened.cards.map((card) => card.printingId),
      draft.setCode,
    );
    const { packs, basics } = takeOutBasics([[opened]], (printingId) => {
      const card = facts.get(printingId);
      return card !== undefined && isBasicLand(card);
    });
    const people = seatsInOrder(draft)
      .filter((seat) => !isBot(seat))
      .map((seat) => seat.userId);
    return ok({ pack: packs[0][0], basics: dealBasics(basics, people, context.rng) });
  }

  /** The player's choices, with a Lore Seeker's pack opened if they asked for one. */
  async function resolveChoices(
    services: DraftsServices,
    actor: Actor,
    draft: Draft,
    drafting: CardRef | null,
    choices: PickChoices | undefined,
    context: StepContext,
  ): Promise<Result<StepChoices, LorePackUnavailable | InsufficientFunds>> {
    const { addPack, ...rest } = choices ?? {};
    // A cube is a practice draft whose picks nobody keeps: no buying or opening packs into it.
    if (addPack === undefined || drafting === null || draft.cube !== null) return ok(rest);
    const card = cardAt(draft, drafting);
    // Only a Lore Seeker adds a pack: anything else ignores the request (and nothing is spent).
    if (
      card === null ||
      abilityOf(context.cards(card.printingId)?.name)?.ability.kind !== "addPack"
    ) {
      return ok(rest);
    }
    const opened = await openLorePack(services, actor, draft, addPack, context);
    return opened.ok ? ok({ ...rest, addPack: opened.value }) : opened;
  }

  function reserveErrorReason(error: ReservePacksError): string {
    switch (error.kind) {
      case "ItemNotFound":
        return "one or more selected packs aren't in your inventory";
      case "AlreadyOpened":
        return "one of those packs has already been opened";
      case "ItemReserved":
        return "one of those packs is already reserved for another draft";
      case "NotAPack":
        return "one of those items isn't a booster pack";
      case "PackMismatch":
        return "those packs don't match this draft's set and booster type";
      default:
        return assertNever(error);
    }
  }

  /** Hosts a new draft: the host takes the first seat and pays the entry fee or reserves packs. */
  async function createDraft(
    actor: Actor,
    input: CreateDraftInput,
  ): Promise<Result<DraftId, CreateDraftError>> {
    const style = input.style ?? "booster";
    const maxSeats = checkSeats(input.maxSeats, style);
    if (!maxSeats.ok) return maxSeats;
    // Nobody picks in Sealed, so there's nothing to time.
    const timer = checkTimer(DRAFT_STYLES[style].drafted ? input.secondsPerPick : null);
    if (!timer.ok) return timer;
    const graceBudget = checkGraceBudget(input.graceBudgetSeconds ?? DEFAULT_GRACE_BUDGET_SECONDS);
    if (!graceBudget.ok) return graceBudget;
    const packItemIds = input.style === "cube" ? undefined : input.packItemIds;
    const neededPacks = DRAFT_STYLES[style].packsPerPlayer;
    if (packItemIds !== undefined && packItemIds.length !== neededPacks) {
      return err({
        kind: "OwnPacksInvalid",
        reason: `this format needs ${neededPacks} packs`,
      });
    }
    const hostPackSource: PackSource =
      packItemIds !== undefined ? { kind: "ownPacks", itemIds: packItemIds } : { kind: "entryFee" };

    return unitOfWork.run<DraftId, CreateDraftError>(async (services) => {
      const free = await checkNotInADraft(services, actor);
      if (!free.ok) return free;
      const table = await tableFor(services, actor, input, maxSeats.value);
      if (!table.ok) return table;

      const now = clock.now();
      const fresh = newDraft({
        hostId: actor.userId,
        style,
        ...table.value,
        timer: timer.value,
        graceBudgetSeconds: graceBudget.value,
        shrinkingTimer: DRAFT_STYLES[style].drafted ? (input.shrinkingTimer ?? false) : false,
        hostPackSource,
        now,
      });
      const draftId = await services.drafts.create(fresh);
      // An error here rolls back the new draft too.
      if (hostPackSource.kind === "ownPacks") {
        if (table.value.setCode === null) {
          return err({ kind: "OwnPacksInvalid", reason: "cube drafts don't use inventory packs" });
        }
        const reserved = await reservePacksForDraft(services, {
          ownerId: actor.userId,
          itemIds: hostPackSource.itemIds,
          setCode: table.value.setCode,
          boosterType: table.value.boosterType,
          reservedRef: `draft:${draftId}`,
        });
        if (!reserved.ok) {
          return err({ kind: "OwnPacksInvalid", reason: reserveErrorReason(reserved.error) });
        }
      } else {
        const paid = await chargeFee(services, { ...fresh, id: draftId }, actor, now);
        if (!paid.ok) return paid;
      }
      return ok(draftId);
    });
  }

  /**
   * Where a new table's packs come from and what it costs: boosters at store price, or a cube
   * copied from one of the host's decks, free, seating as many as it has packs for.
   */
  async function tableFor(
    services: DraftsServices,
    actor: Actor,
    input: CreateDraftInput,
    maxSeats: number,
  ): Promise<
    Result<
      Pick<NewDraft, "setCode" | "cube" | "boosterType" | "maxSeats" | "entryFee">,
      CubeNotFound | CubeTooSmall | BoosterNotDraftable | PriceUnavailable
    >
  > {
    if (input.style === "cube") {
      const cube = await services.draftCatalog.cubeList(actor.userId, input.deckId);
      if (cube === null) return err({ kind: "CubeNotFound" });
      const fits = cubeSeatsFor(cube.printings.length);
      if (fits < DRAFT_STYLES.cube.minSeats) {
        return err({
          kind: "CubeTooSmall",
          cards: cube.printings.length,
          needed: DRAFT_STYLES.cube.minSeats * CUBE_PACK_SIZE * DRAFT_STYLES.cube.packsPerPlayer,
        });
      }
      return ok({
        setCode: null,
        cube,
        boosterType: "cube",
        maxSeats: Math.min(maxSeats, fits),
        entryFee: Cents.of(0),
      });
    }
    if ((await services.draftCatalog.draftable(input.setCode, input.boosterType)) === null) {
      return err({ kind: "BoosterNotDraftable" });
    }
    const packPrice = await services.draftCatalog.packPrice(input.setCode, input.boosterType);
    if (packPrice === null) return err({ kind: "PriceUnavailable" });
    return ok({
      setCode: input.setCode,
      cube: null,
      boosterType: input.boosterType,
      maxSeats,
      entryFee: Cents.of(packPrice * DRAFT_STYLES[input.style ?? "booster"].packsPerPlayer),
    });
  }

  async function joinDraft(
    actor: Actor,
    draftId: DraftId,
    options: Readonly<{ packItemIds?: readonly ItemId[] }> = {},
  ): Promise<Result<void, JoinDraftError>> {
    return withDraft<void, JoinDraftError>(draftId, async (services, draft, now) => {
      if (seatOf(draft, actor.userId) !== null) return ok(); // already seated: nothing to do
      const free = await checkNotInADraft(services, actor);
      if (!free.ok) return free;
      let packSource: PackSource = { kind: "entryFee" };
      if (options.packItemIds !== undefined) {
        if (draft.cube !== null || draft.setCode === null) {
          return err({ kind: "OwnPacksInvalid", reason: "cube drafts don't use inventory packs" });
        }
        const neededPacks = DRAFT_STYLES[draft.style].packsPerPlayer;
        if (options.packItemIds.length !== neededPacks) {
          return err({
            kind: "OwnPacksInvalid",
            reason: `this format needs ${neededPacks} packs`,
          });
        }
        packSource = { kind: "ownPacks", itemIds: options.packItemIds };
      }
      const joined = joinTable(draft, actor.userId, now, packSource);
      if (!joined.ok) return joined;
      if (packSource.kind === "ownPacks" && draft.setCode !== null) {
        const reserved = await reservePacksForDraft(services, {
          ownerId: actor.userId,
          itemIds: packSource.itemIds,
          setCode: draft.setCode,
          boosterType: draft.boosterType,
          reservedRef: `draft:${draft.id}`,
        });
        if (!reserved.ok) {
          return err({ kind: "OwnPacksInvalid", reason: reserveErrorReason(reserved.error) });
        }
      } else {
        const paid = await chargeFee(services, draft, actor, now);
        if (!paid.ok) return paid;
      }
      await settle(services, draft, joined.value, now);
      return ok();
    });
  }

  /** Leaves a lobby with a refund (or released packs). The host leaving closes it for everyone. */
  async function leaveDraft(
    actor: Actor,
    draftId: DraftId,
  ): Promise<Result<void, LeaveDraftError>> {
    return withDraft<void, LeaveDraftError>(draftId, async (services, draft, now) => {
      const left = leaveTable(draft, actor.userId);
      if (!left.ok) return left;
      const refunds = left.value.refunds.filter((refund) => refund.amount > 0);
      const name = refunds.length > 0 ? await tableName(services, draft) : "";
      for (const refund of refunds) {
        await receive(services, {
          userId: refund.userId,
          amount: refund.amount,
          kind: "draft_refund",
          note: name,
          ref: `draft:${draft.id}`,
          now,
        });
      }
      if (left.value.releasedPackIds.length > 0) {
        await releasePacksForDraft(services, {
          itemIds: left.value.releasedPackIds,
          reservedRef: `draft:${draft.id}`,
        });
      }
      await settle(services, draft, left.value.draft, now);
      return ok();
    });
  }

  /** The host starts the draft: every seat's packs are opened now, with fresh seeds (rule 4). */
  async function startDraft(
    actor: Actor,
    draftId: DraftId,
  ): Promise<Result<void, StartDraftError>> {
    return withDraft<void, StartDraftError>(draftId, async (services, draft, now) => {
      const ready = checkCanStart(draft, actor.userId);
      if (!ready.ok) return ready;
      if (draft.cube !== null) {
        // A cube's packs are dealt from its list; it has no basic lands to hand out.
        const seed = seeds.newSeed();
        const dealtPacks = dealCube(draft.cube, draft.seats.length, seededRng(seed), seed);
        await save(services, draft, startTable(draft, dealtPacks, now), now);
        return ok();
      }
      if (draft.setCode === null) return err({ kind: "BoosterNotDraftable" });
      const orderedSeats = seatsInOrder(draft);
      const needsStoreBooster = orderedSeats.some((seat) => seat.packSource.kind === "entryFee");
      const loaded = needsStoreBooster
        ? await loadBooster(services, { setCode: draft.setCode, boosterType: draft.boosterType })
        : null;
      if (needsStoreBooster && loaded === null) return err({ kind: "BoosterNotDraftable" });
      const opened: OpenedPack[][] = [];
      // One row of packs per seat, in the order seats will sit (startTable renumbers them so).
      for (const seat of orderedSeats) {
        const packs: OpenedPack[] = [];
        if (seat.packSource.kind === "ownPacks") {
          for (const itemId of seat.packSource.itemIds) {
            const seed = seeds.newSeed();
            const pack = await openPackForDraft(services, {
              ownerId: seat.userId,
              itemId,
              seed,
              now,
              reservedRef: `draft:${draft.id}`,
            });
            if (!pack.ok) {
              return pack.error.kind === "BoosterUnavailable"
                ? err({ kind: "BoosterNotDraftable" })
                : err({
                    kind: "OwnPacksInvalid",
                    reason: "a reserved pack is no longer available",
                  });
            }
            packs.push({ seed, cards: pack.value.cards });
          }
        } else if (loaded !== null) {
          for (let round = 1; round <= DRAFT_STYLES[draft.style].packsPerPlayer; round += 1) {
            const seed = seeds.newSeed();
            const pack = openPack(loaded.config, loaded.facts, seed);
            packs.push({ seed, cards: pack.cards });
          }
        }
        opened.push(packs);
      }
      // Basic lands leave the packs and are dealt to the people at the table (rule 15).
      const facts = await services.draftCatalog.cardFacts(
        opened.flat().flatMap((pack) => pack.cards.map((card) => card.printingId)),
        draft.setCode,
      );
      const { packs, basics } = takeOutBasics(opened, (printingId) => {
        const card = facts.get(printingId);
        return card !== undefined && isBasicLand(card);
      });
      const people = orderedSeats.filter((seat) => !isBot(seat)).map((seat) => seat.userId);
      const dealt = dealBasics(basics, people, seededRng(seeds.newSeed()));
      const started =
        draft.style === "winston"
          ? startWinston(draft, packs, now, seededRng(seeds.newSeed()), dealt)
          : startTable(draft, packs, now, dealt);
      // Nobody has drafted yet, so no card can be "no longer owned".
      await save(services, draft, started, now);
      return ok();
    });
  }

  /** Drafts one card: one step of a turn with a pack (design doc 18, section 7). */
  async function makePick(actor: Actor, input: PickInput): Promise<Result<void, PickError>> {
    return withDraft<void, PickError>(input.draftId, async (services, draft, now) => {
      const seat = seatOf(draft, actor.userId);
      if (seat === null) return err({ kind: "NotSeated" });
      const context = await contextFor(services, draft, now);
      const drafting =
        input.slot === "random" ? null : { packNumber: input.packNumber, slot: input.slot };
      const choices = await resolveChoices(
        services,
        actor,
        draft,
        drafting,
        input.choices,
        context,
      );
      if (!choices.ok) return choices;
      const stepped = draftStep(
        draft,
        {
          seatNumber: seat.seatNumber,
          packNumber: input.packNumber,
          slot: input.slot,
          auto: false,
          choices: choices.value,
        },
        context,
      );
      if (!stepped.ok) return stepped;
      // Drafting also shows the player is here.
      const here = markSeatPresence(stepped.value.draft, actor.userId, true, now);
      return save(services, draft, here, now);
    });
  }

  /** The choices about a card drawn at random (Archdemon of Paliano), once it's been seen. */
  async function decideCard(
    actor: Actor,
    input: { draftId: DraftId; choices: PickChoices },
  ): Promise<Result<void, AnswerError>> {
    return withDraft<void, AnswerError>(input.draftId, async (services, draft, now) => {
      const seat = seatOf(draft, actor.userId);
      if (seat === null) return err({ kind: "NotSeated" });
      const context = await contextFor(services, draft, now);
      const choices = await resolveChoices(
        services,
        actor,
        draft,
        seat.abilities.awaitingChoices,
        input.choices,
        context,
      );
      if (!choices.ok) return choices;
      const decided = decideOnCard(draft, seat.seatNumber, choices.value, context);
      if (!decided.ok) return decided;
      return save(services, draft, decided.value, now);
    });
  }

  /** A color the player owes (Paliano, the High City; Regicide). */
  async function chooseColor(
    actor: Actor,
    input: { draftId: DraftId; color: Color },
  ): Promise<Result<void, AnswerError>> {
    return withDraft<void, AnswerError>(input.draftId, async (services, draft, now) => {
      const seat = seatOf(draft, actor.userId);
      if (seat === null) return err({ kind: "NotSeated" });
      const context = await contextFor(services, draft, now);
      const chosen = chooseTableColor(draft, seat.seatNumber, input.color, context);
      if (!chosen.ok) return chosen;
      return save(services, draft, chosen.value, now);
    });
  }

  /** Whispergear Sneak: look at a pack. */
  async function peekWithSneak(
    actor: Actor,
    input: { draftId: DraftId; card: CardRef; packNumber: number },
  ): Promise<Result<void, AnswerError>> {
    return withDraft<void, AnswerError>(input.draftId, async (services, draft, now) => {
      const seat = seatOf(draft, actor.userId);
      if (seat === null) return err({ kind: "NotSeated" });
      const context = await contextFor(services, draft, now);
      const peeked = peekAtPack(draft, seat.seatNumber, input.card, input.packNumber, context);
      if (!peeked.ok) return peeked;
      return save(services, draft, peeked.value, now);
    });
  }

  /** Illusionary Informant: see the next card another player drafts. */
  async function watchWithInformant(
    actor: Actor,
    input: { draftId: DraftId; card: CardRef; targetSeat: number },
  ): Promise<Result<void, AnswerError>> {
    return withDraft<void, AnswerError>(input.draftId, async (services, draft, now) => {
      const seat = seatOf(draft, actor.userId);
      if (seat === null) return err({ kind: "NotSeated" });
      const context = await contextFor(services, draft, now);
      const watching = watchPlayer(draft, seat.seatNumber, input.card, input.targetSeat, context);
      if (!watching.ok) return watching;
      return save(services, draft, watching.value, now);
    });
  }

  /**
   * One Deal Broker step (design doc 18): the broker reveals a card or makes no deal, the others
   * offer a card or nothing, the broker accepts one offer or none.
   */
  async function answerDeal(actor: Actor, input: DealAnswer): Promise<Result<void, AnswerError>> {
    return withDraft<void, AnswerError>(input.draftId, async (services, draft, now) => {
      const seat = seatOf(draft, actor.userId);
      if (seat === null) return err({ kind: "NotSeated" });
      const context = await contextFor(services, draft, now);
      const answered =
        input.step === "reveal"
          ? revealForDeal(draft, seat.seatNumber, input.card, context)
          : input.step === "offer"
            ? offerForDeal(draft, seat.seatNumber, input.card, context)
            : acceptDeal(draft, seat.seatNumber, input.offerSeat, context);
      if (!answered.ok) return answered;
      return save(services, draft, answered.value, now);
    });
  }

  /** The host ends the deals: pools are final as they are (timer off, someone has gone). */
  async function endDeals(actor: Actor, draftId: DraftId): Promise<Result<void, EndDealsError>> {
    return withDraft<void, EndDealsError>(draftId, async (services, draft, now) => {
      if (draft.hostId !== actor.userId) return err({ kind: "NotHost" });
      if (draft.status !== "dealing") return err({ kind: "DraftNotRunning" });
      const ended = endDealsNow(draft, await contextFor(services, draft, now));
      return settle(services, draft, ended, now);
    });
  }

  /** The host does what a player who has gone would do: a pick, an owed color, a deal step. */
  async function pickForAway(
    actor: Actor,
    input: { draftId: DraftId; seatNumber: number },
  ): Promise<Result<void, PickForAwayError>> {
    return withDraft<void, PickForAwayError>(input.draftId, async (services, draft, now) => {
      if (draft.hostId !== actor.userId) return err({ kind: "NotHost" });
      const context = await contextFor(services, draft, now);
      const acted = pickForAwaySeat(draft, input.seatNumber, context, choosingWith(context.cards));
      if (!acted.ok) return acted;
      return save(services, draft, acted.value.draft, now);
    });
  }

  /**
   * Records that a seat's browser is here or has gone (section 7). Does nothing for someone who
   * isn't seated, so any signed-in player can watch a lobby.
   */
  async function markPresence(actor: Actor, draftId: DraftId, here: boolean): Promise<void> {
    await unitOfWork.run<void, never>(async (services) => {
      const now = clock.now();
      if (services.drafts.touchPresence) {
        const outcome = await services.drafts.touchPresence(
          draftId,
          actor.userId,
          here,
          now,
          AWAY_AFTER_SECONDS * 1000,
        );
        if (outcome.kind === "changed") {
          await services.draftNotifier.changed(draftId, outcome.version);
        }
        return ok();
      }
      const draft = await services.drafts.lock(draftId);
      if (draft === null) return ok();
      const after = markSeatPresence(draft, actor.userId, here, now);
      // The same object back means "not seated here": nothing to save.
      if (after === draft) return ok();
      await settle(services, draft, after, now);
      return ok();
    });
  }

  /**
   * The worker's job (rule 10): every draft with a deadline that has passed gets its grace or its
   * automatic action, each draft in its own transaction. One failing draft is reported in `failed`
   * and never blocks the rest.
   */
  async function runTimers(): Promise<TimerReport> {
    const due = await unitOfWork.run<DraftId[], never>(async (services) =>
      ok(await services.drafts.withDeadlineBefore(clock.now())),
    );
    let autoPicks = 0;
    let extensions = 0;
    const failed: TimerFailure[] = [];
    for (const draftId of due.ok ? due.value : []) {
      try {
        const result = await withDraft<void, CardNoLongerOwned>(
          draftId,
          async (services, draft, now) => {
            const context = await contextFor(services, draft, now);
            const outcome = runTableTimers(draft, context, choosingWith(context.cards));
            autoPicks += outcome.autoPicks.length;
            extensions += outcome.extensions;
            return save(services, draft, outcome.draft, now);
          },
        );
        if (!result.ok) {
          failed.push({ draftId, reason: result.error.kind });
        }
      } catch (error) {
        failed.push({ draftId, reason: "defect", error });
      }
    }
    return {
      drafts: due.ok ? due.value.length : 0,
      autoPicks,
      extensions,
      ...(failed.length > 0 ? { failed } : {}),
    };
  }

  /** Makes the draft deck again, for a player who had no room, or deleted it. */
  async function makeDraftDeck(
    actor: Actor,
    draftId: DraftId,
  ): Promise<Result<DeckId, MakeDraftDeckError>> {
    return withDraft<DeckId, MakeDraftDeckError>(draftId, async (services, draft, now) => {
      const seat = seatOf(draft, actor.userId);
      if (seat === null) return err({ kind: "NotSeated" });
      if (draft.status !== "finished") return err({ kind: "DraftNotFinished" });
      return makeDeckFor(services, draft, seat, await loadFacts(services, draft), now);
    });
  }

  /**
   * The host of a lobby adds a bot, paying its entry fee (free for a cube draft); its picks will
   * go to the host (rule 16).
   */
  async function addBot(actor: Actor, draftId: DraftId): Promise<Result<void, AddBotError>> {
    return withDraft<void, AddBotError>(draftId, async (services, draft, now) => {
      const added = addBotSeat(draft, actor.userId, now);
      if (!added.ok) return added;
      const bot = added.value.seats[added.value.seats.length - 1];
      const paid = await chargeFee(services, draft, actor, now, ` (Bot ${bot.botNumber})`);
      if (!paid.ok) return paid;
      await settle(services, draft, added.value, now);
      return ok();
    });
  }

  /** The host takes a bot out of the lobby, with its fee refunded. */
  async function removeBot(
    actor: Actor,
    input: { draftId: DraftId; botNumber: number },
  ): Promise<Result<void, RemoveBotError>> {
    return withDraft<void, RemoveBotError>(input.draftId, async (services, draft, now) => {
      const removed = removeBotSeat(draft, actor.userId, input.botNumber);
      if (!removed.ok) return removed;
      if (removed.value.refund.amount > 0) {
        await receive(services, {
          userId: removed.value.refund.userId,
          amount: removed.value.refund.amount,
          kind: "draft_refund",
          note: `${await tableName(services, draft)} (Bot ${input.botNumber})`,
          ref: `draft:${draft.id}`,
          now,
        });
      }
      await settle(services, draft, removed.value.draft, now);
      return ok();
    });
  }

  /** The host kicks a human player from the lobby, refunding their entry fee or releasing packs. */
  async function kickPlayer(
    actor: Actor,
    input: { draftId: DraftId; seatNumber: number },
  ): Promise<Result<void, KickPlayerError>> {
    return withDraft<void, KickPlayerError>(input.draftId, async (services, draft, now) => {
      const kicked = kickLobbyPlayer(draft, actor.userId, input.seatNumber);
      if (!kicked.ok) return kicked;
      if (kicked.value.refund.amount > 0) {
        await receive(services, {
          userId: kicked.value.refund.userId,
          amount: kicked.value.refund.amount,
          kind: "draft_refund",
          note: await tableName(services, draft),
          ref: `draft:${draft.id}`,
          now,
        });
      }
      if (kicked.value.releasedPackIds.length > 0) {
        await releasePacksForDraft(services, {
          itemIds: kicked.value.releasedPackIds,
          reservedRef: `draft:${draft.id}`,
        });
      }
      await settle(services, draft, kicked.value.draft, now);
      return ok();
    });
  }

  async function actOnWinston(
    actor: Actor,
    draftId: DraftId,
    step: (draft: Draft, seatNumber: number, now: Date) => Result<Draft, WinstonActionError>,
  ): Promise<Result<void, WinstonPickError>> {
    return withDraft<void, WinstonPickError>(draftId, async (services, draft, now) => {
      const seat = seatOf(draft, actor.userId);
      if (seat === null) return err({ kind: "NotSeated" });
      const next = step(draft, seat.seatNumber, now);
      if (!next.ok) return next;
      const here = markSeatPresence(next.value, actor.userId, true, now);
      return save(services, draft, here, now);
    });
  }

  /** Winston draft: the active player takes the pile they are looking at. */
  function takeWinstonPile(
    actor: Actor,
    draftId: DraftId,
  ): Promise<Result<void, WinstonPickError>> {
    return actOnWinston(actor, draftId, takeWinstonTablePile);
  }

  /** Winston draft: the active player passes the current pile (adds a card from stack). */
  function passWinstonPile(
    actor: Actor,
    draftId: DraftId,
  ): Promise<Result<void, WinstonPickError>> {
    return actOnWinston(actor, draftId, passWinstonTablePile);
  }

  /** The draft as this player may see it (design doc 18, section 4), or null if there's none. */
  async function view(actor: Actor, draftId: DraftId): Promise<DraftSeen | null> {
    const seen = await unitOfWork.run<DraftSeen | null, never>(async (services) => {
      const draft = await services.drafts.find(draftId);
      if (draft === null) return ok(null);
      const context = await contextFor(services, draft, clock.now());
      return ok(visibleTo(draft, seatOf(draft, actor.userId)?.seatNumber ?? null, context));
    });
    return seen.ok ? seen.value : null;
  }

  return {
    createDraft,
    joinDraft,
    leaveDraft,
    startDraft,
    makePick,
    takeWinstonPile,
    passWinstonPile,
    decideCard,
    chooseColor,
    peekWithSneak,
    watchWithInformant,
    answerDeal,
    endDeals,
    pickForAway,
    markPresence,
    runTimers,
    makeDraftDeck,
    addBot,
    removeBot,
    kickPlayer,
    view,
  };
}

export type Drafts = ReturnType<typeof makeDrafts>;
