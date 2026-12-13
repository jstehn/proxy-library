import Link from "next/link";
import { formatProductBooster } from "@/modules/collection/real";
import { readPage } from "@/server/page-instance";
import { RealImporter } from "./importer";
import { Page } from "@/ui/page";

// Import real cards (design doc 16, section 7) or record booster pulls for a real product (Task #90).

export default async function RealImportPage(props: PageProps<"/collection/real/import">) {
  const { actor, reads } = await readPage();
  const searchParams = await props.searchParams;
  const rawProductId =
    typeof searchParams.productId === "string" ? Number(searchParams.productId) : NaN;
  const realProductId =
    Number.isSafeInteger(rawProductId) && rawProductId > 0 ? rawProductId : null;
  const product =
    realProductId !== null ? await reads.realCollection.productOf(actor, realProductId) : null;
  const boosterSummary = product !== null ? product.boosters.map(formatProductBooster) : [];

  return (
    <Page width="5xl">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">
          {product !== null ? `Record booster pulls — ${product.name}` : "Import real cards"}
        </h1>
        {product !== null ? (
          <p className="text-muted text-sm">
            Paste or upload the cards you pulled from <strong>{product.name}</strong>
            {boosterSummary.length > 0 && ` (${boosterSummary.join(", ")})`}
            {product.recordedPullCount > 0 &&
              ` · ${product.recordedPullCount} ${product.recordedPullCount === 1 ? "pull" : "pulls"} already recorded`}
            . Recorded pulls are added to your real collection and will also be backed out if you
            later remove this product with its cards.{" "}
            <Link href="/collection/real" className="underline">
              Back to your real collection
            </Link>
          </p>
        ) : (
          <p className="text-muted text-sm">
            Paste a list as deck sites write it (<code>4 Lightning Bolt</code>,{" "}
            <code>1 Sol Ring (C21) 263 *F*</code>), or choose a collection file from Moxfield or
            ManaBox, or one exported from here. A card named without a set becomes its newest
            regular printing; change any line before importing. Condition and language are ignored.{" "}
            <Link href="/collection/real" className="underline">
              Back to your real collection
            </Link>
          </p>
        )}
      </header>
      <RealImporter product={product !== null ? { id: product.id, name: product.name } : null} />
    </Page>
  );
}
