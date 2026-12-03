import {
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFName,
  PDFNull,
  PDFNumber,
  type PDFDocument,
  type PDFRef,
} from "pdf-lib";

// Writes a real PDF 1.7 `/Outlines` bookmark tree into a pdf-lib document and sets
// `/PageMode /UseOutlines` so viewers open with the bookmark sidebar ready (design doc 79).

export type PdfBookmarkTarget = Readonly<{
  title: string;
  level: 1 | 2;
  pageRef: PDFRef;
  topY: number;
}>;

type OutlineNode = {
  title: string;
  pageRef: PDFRef;
  topY: number;
  children: OutlineNode[];
};

function nestBookmarks(flat: readonly PdfBookmarkTarget[]): OutlineNode[] {
  const roots: OutlineNode[] = [];
  for (const item of flat) {
    const node: OutlineNode = {
      title: item.title,
      pageRef: item.pageRef,
      topY: item.topY,
      children: [],
    };
    const lastRoot = roots[roots.length - 1];
    if (item.level === 2 && lastRoot !== undefined) {
      lastRoot.children.push(node);
    } else {
      roots.push(node);
    }
  }
  return roots;
}

/** Attaches a nested `/Outlines` bookmark tree to `document.catalog`. */
export function attachPdfOutlines(
  document: PDFDocument,
  bookmarks: readonly PdfBookmarkTarget[],
): void {
  if (bookmarks.length === 0) return;

  const pdfContext = document.context;
  const roots = nestBookmarks(bookmarks);
  const rootDict = PDFDict.withContext(pdfContext);
  const rootRef = pdfContext.register(rootDict);

  function buildList(
    nodes: readonly OutlineNode[],
    parentRef: PDFRef,
  ): {
    firstRef: PDFRef;
    lastRef: PDFRef;
    visibleCount: number;
  } {
    const entries = nodes.map((node) => {
      const dict = PDFDict.withContext(pdfContext);
      const ref = pdfContext.register(dict);
      return { node, dict, ref };
    });

    let visibleCount = 0;

    for (let index = 0; index < entries.length; index += 1) {
      const current = entries[index];
      if (current === undefined) continue;
      const { node, dict, ref } = current;

      dict.set(PDFName.of("Title"), PDFHexString.fromText(node.title));
      dict.set(PDFName.of("Parent"), parentRef);

      const previous = entries[index - 1];
      if (previous !== undefined) dict.set(PDFName.of("Prev"), previous.ref);

      const next = entries[index + 1];
      if (next !== undefined) dict.set(PDFName.of("Next"), next.ref);

      const destination = PDFArray.withContext(pdfContext);
      destination.push(node.pageRef);
      destination.push(PDFName.of("XYZ"));
      destination.push(PDFNull);
      destination.push(PDFNumber.of(Math.round(node.topY)));
      destination.push(PDFNull);
      dict.set(PDFName.of("Dest"), destination);

      visibleCount += 1;

      if (node.children.length > 0) {
        const sub = buildList(node.children, ref);
        dict.set(PDFName.of("First"), sub.firstRef);
        dict.set(PDFName.of("Last"), sub.lastRef);
        // Positive /Count means the parent bookmark is expanded by default.
        dict.set(PDFName.of("Count"), PDFNumber.of(sub.visibleCount));
        visibleCount += sub.visibleCount;
      }
    }

    const first = entries[0];
    const last = entries[entries.length - 1];
    if (first === undefined || last === undefined) {
      throw new Error("buildList called with empty nodes");
    }
    return { firstRef: first.ref, lastRef: last.ref, visibleCount };
  }

  const top = buildList(roots, rootRef);
  rootDict.set(PDFName.of("Type"), PDFName.of("Outlines"));
  rootDict.set(PDFName.of("First"), top.firstRef);
  rootDict.set(PDFName.of("Last"), top.lastRef);
  rootDict.set(PDFName.of("Count"), PDFNumber.of(top.visibleCount));

  document.catalog.set(PDFName.of("Outlines"), rootRef);
  document.catalog.set(PDFName.of("PageMode"), PDFName.of("UseOutlines"));
}
