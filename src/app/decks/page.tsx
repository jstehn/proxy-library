import Link from "next/link";
import { FORMATS } from "@/modules/decks";
import { readPage } from "@/server/page-instance";
import { Button } from "@/ui/button";
import { Input, Select } from "@/ui/field";
import { Alert } from "@/ui/form";
import { Page } from "@/ui/page";
import { DecksBrowser } from "./_components/decks-browser";
import { createDeckAction } from "./actions";
import { FORMAT_LABELS } from "./labels";

export default async function DecksPage(props: PageProps<"/decks">) {
  const { actor, reads } = await readPage();
  const searchParams = await props.searchParams;
  const [allDecks, folders] = await Promise.all([
    reads.decks.decksFor(actor),
    reads.decks.foldersFor(actor),
  ]);
  // ?show=drafts opens directly on the Drafts view (design doc 17).
  const onlyDrafts = searchParams.show === "drafts";
  const error = searchParams.error;

  return (
    <Page spacing="roomy">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold">Decks</h1>
          <p className="text-muted text-sm">
            Build from the cards you own, organize by folder or tag, and print proxies to play with.
          </p>
          <p className="flex flex-wrap gap-3 text-sm">
            <Link href="/decks/shared" className="underline">
              Decks shared by the playgroup
            </Link>
            <Link href="/decks/to-get" className="underline">
              Cards to get for all your decks
            </Link>
            <Link href="/decks/commanders" className="underline">
              Find a commander
            </Link>
          </p>
        </div>

        <form
          action={createDeckAction}
          className="flex flex-wrap items-center gap-2 sm:justify-end"
        >
          <Input
            name="name"
            placeholder="New deck name"
            aria-label="Deck name"
            required
            maxLength={60}
            controlSize="sm"
            className="w-52"
          />
          <Select name="format" aria-label="Format" defaultValue="commander" controlSize="sm">
            {FORMATS.map((format) => (
              <option key={format} value={format}>
                {FORMAT_LABELS[format]}
              </option>
            ))}
          </Select>
          <Button type="submit" size="sm">
            Create deck
          </Button>
        </form>
      </header>

      {typeof error === "string" && <Alert tone="error">{error}</Alert>}

      <DecksBrowser
        decks={allDecks}
        folders={folders}
        initialFolderView={onlyDrafts ? "drafts" : "all"}
      />
    </Page>
  );
}
