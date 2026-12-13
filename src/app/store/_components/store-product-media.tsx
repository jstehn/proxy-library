import Link from "next/link";
import type { PrintingCard } from "@/modules/catalog";
import type { FeaturedArt, ProductForSale } from "@/modules/store";
import { CardWithPreview } from "@/app/_components/card-preview";
import { shapeForCategory } from "@/ui/mtg/product-art";
import { ProductImage } from "@/ui/mtg/product-image";
import { productLabel } from "../labels";
import { PreconCommanderLinks } from "./precon-commanders";
import { resolvePreconCommanders } from "./precon-preview-helpers";

export type StoreProductMediaProps = Readonly<{
  product: ProductForSale;
  setCode: string;
  setName: string;
  keyruneCode: string;
  fallbackFeatured: FeaturedArt | null;
  commanders: ReadonlyMap<string, PrintingCard>;
  /** Optional link around the ProductImage (used on /store search results to jump to the set). */
  imageHref?: string;
}>;

/**
 * Renders a store product's primary image (official box photo when assigned, else face commander
 * card for precons, else generated art) plus compact hoverable/clickable commander preview links.
 */
export function StoreProductMedia(props: StoreProductMediaProps) {
  const { product, setCode, setName, keyruneCode, fallbackFeatured, commanders, imageHref } = props;
  const { faceCommander, altCommanders } = resolvePreconCommanders(product, commanders);
  const hasOfficialPhoto = product.photoIds.length > 0;
  const showCommanderCard = faceCommander !== undefined && !hasOfficialPhoto;
  const artFeatured = product.featured ?? fallbackFeatured;

  const productImage = (
    <ProductImage
      photoIds={product.photoIds}
      setCode={setCode}
      setName={setName}
      keyruneCode={keyruneCode}
      label={productLabel(product.name, setName)}
      shape={shapeForCategory(product.category)}
      featuredPrintingId={artFeatured?.printingId}
      artist={artFeatured?.artist}
    />
  );

  return (
    <>
      {showCommanderCard ? (
        <CardWithPreview printing={faceCommander} caption={`Commander: ${faceCommander.name}`} />
      ) : imageHref !== undefined ? (
        <Link href={imageHref}>{productImage}</Link>
      ) : (
        productImage
      )}
      <PreconCommanderLinks
        faceCommander={hasOfficialPhoto ? faceCommander : undefined}
        altCommanders={altCommanders}
      />
    </>
  );
}
