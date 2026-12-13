import { notFound } from "next/navigation";
import { pageNumber, Pagination } from "@/app/_components/card-filters";
import { CardWithPreview } from "@/app/_components/card-preview";
import { CardPreviewGroup } from "@/app/_components/card-preview-group";
import { type PrintingCard } from "@/modules/catalog";
import { type ProductForSale } from "@/modules/store";
import { Cents } from "@/shared/kernel";
import { shapeForCategory } from "@/ui/mtg/product-art";
import { KeyArt, ProductImage } from "@/ui/mtg/product-image";
import { KeyruneStylesheet, SetSymbol } from "@/ui/mtg/set-symbol";
import { categoryLabel, productLabel } from "../labels";
import { BuyForm } from "./buy-form";
import { ProductContentsModal } from "./product-contents-modal";
import { RealProductForm } from "./real-product-form";
import { readPage } from "@/server/page-instance";
import { Page } from "@/ui/page";
import { Price } from "@/ui/mtg/price";

// Cap products per page so massive sets like Secret Lair Drop (SLD) don't render ~1,000 items at once.
const PRODUCTS_PER_PAGE = 60;

export default async function StoreSetPage(props: PageProps<"/store/[code]">) {
  const { actor, capabilities, reads } = await readPage();
  const { code } = await props.params;
  const searchParams = await props.searchParams;

  const page = await reads.store.page(code);
  if (page === null) notFound();
  const { set } = page;
  const pageCount = Math.max(1, Math.ceil(page.products.length / PRODUCTS_PER_PAGE));
  const currentPage = Math.min(pageNumber(searchParams), pageCount);
  const startIndex = (currentPage - 1) * PRODUCTS_PER_PAGE;
  const visibleProducts = page.products.slice(startIndex, startIndex + PRODUCTS_PER_PAGE);

  const today = capabilities.now().toISOString().slice(0, 10);
  const [commanders, ownedForReal] = await Promise.all([
    capabilities.printingDetails(
      visibleProducts.flatMap((product) => (product.featured ? [product.featured.printingId] : [])),
    ),
    reads.realCollection.productCounts(
      actor,
      visibleProducts.map((product) => product.id),
    ),
  ]);
  // A Commander deck shows its commander's whole card (readable on hover), so it's clear who
  // leads the deck.
  const commanderOf = (product: ProductForSale): PrintingCard | undefined =>
    product.featured ? commanders.get(product.featured.printingId) : undefined;

  // Group the visible products by category, keeping the query's order.
  const groups = new Map<string, ProductForSale[]>();
  for (const product of visibleProducts) {
    const label = categoryLabel(product.category);
    groups.set(label, [...(groups.get(label) ?? []), product]);
  }

  return (
    <Page width="6xl" spacing="roomy">
      <KeyruneStylesheet />
      {set.keyArtId && (
        <KeyArt
          imageId={set.keyArtId}
          alt={`${set.name} key art`}
          sizes="(min-width: 1152px) 1152px, 100vw"
          className="rounded-xl"
        />
      )}
      <header className="flex items-center gap-3">
        <SetSymbol
          keyruneCode={set.keyruneCode}
          fallbackCode={set.parentKeyruneCode}
          className="text-4xl"
        />
        <div>
          <h1 className="text-2xl font-semibold">{set.name}</h1>
          <p className="text-muted text-sm">
            {set.code} · released {set.releaseDate} · prices are MSRP, or more when the cards inside
            sell back for more
          </p>
        </div>
      </header>

      {[...groups].map(([label, products]) => (
        <section key={label} className="flex flex-col gap-3">
          <h2 className="text-lg font-medium">{label}</h2>
          <CardPreviewGroup
            cards={products.flatMap((product) => {
              const commander = commanderOf(product);
              return commander ? [{ printing: commander }] : [];
            })}
          >
            <ul className="grid grid-cols-2 gap-6 sm:grid-cols-3 lg:grid-cols-4">
              {products.map((product) => {
                const commander = commanderOf(product);
                return (
                  <li key={product.id} className="flex flex-col gap-2">
                    {commander ? (
                      <CardWithPreview
                        printing={commander}
                        caption={`Commander: ${commander.name}`}
                      />
                    ) : (
                      <ProductImage
                        photoIds={product.photoIds}
                        setCode={set.code}
                        setName={set.name}
                        keyruneCode={set.keyruneCode}
                        label={productLabel(product.name, set.name)}
                        shape={shapeForCategory(product.category)}
                        featuredPrintingId={(product.featured ?? set.featured)?.printingId}
                        artist={(product.featured ?? set.featured)?.artist}
                      />
                    )}
                    <span className="text-sm leading-tight font-medium">{product.name}</span>
                    {product.msrp > product.listPrice ? (
                      <span className="flex flex-col text-sm tabular-nums">
                        <span>
                          {Cents.format(product.msrp)}{" "}
                          <s className="text-muted">
                            <Price cents={product.listPrice} />
                          </s>
                        </span>
                        <span className="text-muted text-xs">
                          Priced at what its contents sell back for
                        </span>
                      </span>
                    ) : (
                      <span className="text-sm tabular-nums">
                        <Price cents={product.msrp} />
                      </span>
                    )}
                    {isUpcoming(product.releaseDate, today) && (
                      <span className="text-warning-text text-xs">
                        Releases {formatDay(product.releaseDate)}
                      </span>
                    )}
                    <BuyForm productId={product.id} productName={product.name} />
                    <RealProductForm
                      productId={product.id}
                      productName={product.name}
                      ownedForReal={ownedForReal.get(product.id) ?? 0}
                    />
                    <ProductContentsModal productId={product.id} productName={product.name} />
                  </li>
                );
              })}
            </ul>
          </CardPreviewGroup>
        </section>
      ))}
      <Pagination
        action={`/store/${set.code}`}
        values={{}}
        page={currentPage}
        pageCount={pageCount}
      />
    </Page>
  );
}

/** Whether a WPN release date (e.g. "2026-10-02") is after today ("2026-09-30"). */
function isUpcoming(releaseDate: string | null, today: string): releaseDate is string {
  return releaseDate !== null && releaseDate > today;
}

/** "2026-10-02" → "Oct 2". */
function formatDay(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}
