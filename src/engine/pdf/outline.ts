import {
  PDFArray,
  PDFDict,
  type PDFDocument,
  PDFHexString,
  PDFName,
  PDFNull,
  PDFNumber,
  type PDFObject,
  PDFRef,
  PDFString,
} from "@cantoo/pdf-lib";

export interface OutlineItem {
  title: string;
  pageIndex: number;
  children?: OutlineItem[];
}

/** Writes a fresh outline (bookmarks) tree, replacing any existing one. */
export function writeOutline(doc: PDFDocument, items: OutlineItem[]) {
  if (!items.length) return;
  const ctx = doc.context;
  const pages = doc.getPages();
  const rootRef = ctx.nextRef();

  const build = (list: OutlineItem[], parentRef: PDFRef): { first: PDFRef; last: PDFRef; count: number } => {
    const refs = list.map(() => ctx.nextRef());
    let count = 0;
    list.forEach((item, i) => {
      const page = pages[Math.min(Math.max(item.pageIndex, 0), pages.length - 1)]!;
      const dict = ctx.obj({}) as PDFDict;
      dict.set(PDFName.of("Title"), PDFHexString.fromText(item.title));
      dict.set(PDFName.of("Parent"), parentRef);
      dict.set(PDFName.of("Dest"), ctx.obj([page.ref, PDFName.of("XYZ"), PDFNull, PDFNull, PDFNull]));
      if (i > 0) dict.set(PDFName.of("Prev"), refs[i - 1]!);
      if (i < refs.length - 1) dict.set(PDFName.of("Next"), refs[i + 1]!);
      count++;
      if (item.children?.length) {
        const child = build(item.children, refs[i]!);
        dict.set(PDFName.of("First"), child.first);
        dict.set(PDFName.of("Last"), child.last);
        dict.set(PDFName.of("Count"), PDFNumber.of(child.count));
        count += child.count;
      }
      ctx.assign(refs[i]!, dict);
    });
    return { first: refs[0]!, last: refs[refs.length - 1]!, count };
  };

  const top = build(items, rootRef);
  ctx.assign(
    rootRef,
    ctx.obj({ Type: "Outlines", First: top.first, Last: top.last, Count: PDFNumber.of(top.count) }),
  );
  doc.catalog.set(PDFName.of("Outlines"), rootRef);
  doc.catalog.set(PDFName.of("PageMode"), PDFName.of("UseOutlines"));
}

/** Reads the top-level (or nested) bookmarks with their target page indexes. */
export function readOutline(doc: PDFDocument, { depth = 1 } = {}): OutlineItem[] {
  const ctx = doc.context;
  const lookup = (o: PDFObject | undefined) => (o instanceof PDFRef ? ctx.lookup(o) : o);
  const pageIndex = new Map(doc.getPages().map((p, i) => [p.ref.toString(), i]));
  const outlines = lookup(doc.catalog.get(PDFName.of("Outlines")));
  if (!(outlines instanceof PDFDict)) return [];

  const named = namedDestinations(doc);

  const destPage = (dest: PDFObject | undefined): number | undefined => {
    let d = lookup(dest);
    if (d instanceof PDFName || d instanceof PDFString || d instanceof PDFHexString) {
      const key = d instanceof PDFName ? d.decodeText() : d.decodeText();
      d = lookup(named.get(key));
      if (d instanceof PDFDict) d = lookup(d.get(PDFName.of("D")));
    }
    if (d instanceof PDFArray) {
      const target = d.get(0);
      if (target instanceof PDFRef) return pageIndex.get(target.toString());
      if (target instanceof PDFNumber) return target.asNumber();
    }
    return undefined;
  };

  const walk = (first: PDFObject | undefined, level: number): OutlineItem[] => {
    const out: OutlineItem[] = [];
    let node = lookup(first);
    const seen = new Set<PDFDict>();
    while (node instanceof PDFDict && !seen.has(node)) {
      seen.add(node);
      const title = lookup(node.get(PDFName.of("Title")));
      let page = destPage(node.get(PDFName.of("Dest")));
      if (page === undefined) {
        const action = lookup(node.get(PDFName.of("A")));
        if (action instanceof PDFDict) page = destPage(action.get(PDFName.of("D")));
      }
      const item: OutlineItem = {
        title: title instanceof PDFString || title instanceof PDFHexString ? title.decodeText() : "Untitled",
        pageIndex: page ?? -1,
      };
      if (level < depth) {
        const children = walk(node.get(PDFName.of("First")), level + 1);
        if (children.length) item.children = children;
      }
      out.push(item);
      node = lookup(node.get(PDFName.of("Next")));
    }
    return out;
  };

  return walk(outlines.get(PDFName.of("First")), 1);
}

function namedDestinations(doc: PDFDocument): Map<string, PDFObject> {
  const ctx = doc.context;
  const lookup = (o: PDFObject | undefined) => (o instanceof PDFRef ? ctx.lookup(o) : o);
  const out = new Map<string, PDFObject>();
  const legacy = lookup(doc.catalog.get(PDFName.of("Dests")));
  if (legacy instanceof PDFDict) {
    for (const [k, v] of legacy.entries()) out.set(k.decodeText(), v);
  }
  const names = lookup(doc.catalog.get(PDFName.of("Names")));
  const tree = names instanceof PDFDict ? lookup(names.get(PDFName.of("Dests"))) : undefined;
  const visit = (node: PDFObject | undefined, depth: number) => {
    const n = lookup(node);
    if (!(n instanceof PDFDict) || depth > 32) return;
    const pairs = lookup(n.get(PDFName.of("Names")));
    if (pairs instanceof PDFArray) {
      for (let i = 0; i + 1 < pairs.size(); i += 2) {
        const key = lookup(pairs.get(i));
        if (key instanceof PDFString || key instanceof PDFHexString) out.set(key.decodeText(), pairs.get(i + 1));
      }
    }
    const kids = lookup(n.get(PDFName.of("Kids")));
    if (kids instanceof PDFArray) for (let i = 0; i < kids.size(); i++) visit(kids.get(i), depth + 1);
  };
  visit(tree, 0);
  return out;
}
