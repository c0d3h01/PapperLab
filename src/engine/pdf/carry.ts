import { PDFArray, PDFDict, type PDFDocument, PDFHexString, PDFName, PDFObjectCopier, type PDFObject, PDFRef, PDFString } from "@cantoo/pdf-lib";
import { collectGarbage } from "./images";
import { type OutlineItem, readOutline } from "./outline";

/*
 * pdf-lib's copyPages copies a page and its annotations, but not the
 * document-level structures that make them work: form fields are left out of
 * the AcroForm (so they stop being a form) and bookmarks are lost. These
 * helpers carry both across after pages are copied.
 */

const lookup = (doc: PDFDocument, o: PDFObject | undefined) => (o instanceof PDFRef ? doc.context.lookup(o) : o);
const text = (o: PDFObject | undefined) => (o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : undefined);

/** The top of a widget's field tree. */
function rootField(doc: PDFDocument, widget: PDFDict, widgetRef: PDFRef): { dict: PDFDict; ref: PDFRef } {
  let dict = widget;
  let ref = widgetRef;
  for (let i = 0; i < 32; i++) {
    const parent = dict.get(PDFName.of("Parent"));
    const next = lookup(doc, parent);
    if (!(parent instanceof PDFRef) || !(next instanceof PDFDict)) break;
    dict = next;
    ref = parent;
  }
  return { dict, ref };
}

/** Removes field-tree kids whose widgets are not on any of the document's pages (after a subset copy). */
function prune(doc: PDFDocument, field: PDFDict, fieldRef: PDFRef, widgets: Set<string>): boolean {
  const kids = lookup(doc, field.get(PDFName.of("Kids")));
  if (!(kids instanceof PDFArray)) return widgets.has(fieldRef.toString());
  const keep: PDFObject[] = [];
  for (let i = 0; i < kids.size(); i++) {
    const ref = kids.get(i);
    const kid = lookup(doc, ref);
    if (ref instanceof PDFRef && kid instanceof PDFDict && prune(doc, kid, ref, widgets)) keep.push(ref);
  }
  field.set(PDFName.of("Kids"), doc.context.obj(keep));
  return keep.length > 0;
}

/**
 * Registers the form fields whose widgets sit on `out`'s pages, copied from
 * `sources`. Field names that clash (the same form merged twice) get a
 * suffix so each copy keeps its own value. Returns how many fields were kept.
 */
export function carryForms(out: PDFDocument, sources: PDFDocument[]): number {
  const widgets = new Set<string>();
  const roots = new Map<string, { dict: PDFDict; ref: PDFRef }>();
  for (const page of out.getPages()) {
    const annots = page.node.Annots();
    if (!annots) continue;
    for (let i = 0; i < annots.size(); i++) {
      const ref = annots.get(i);
      const a = lookup(out, ref);
      if (!(ref instanceof PDFRef) || !(a instanceof PDFDict) || a.get(PDFName.of("Subtype"))?.toString() !== "/Widget") continue;
      widgets.add(ref.toString());
      // The copy's /P can point at a stray duplicate of the page; point it at the real one.
      a.set(PDFName.of("P"), page.ref);
      const root = rootField(out, a, ref);
      roots.set(root.ref.toString(), root);
    }
  }
  if (!roots.size) return 0;
  // Drop the stray page duplicates the old /P links pulled in.
  collectGarbage(out);

  const existing = lookup(out, out.catalog.get(PDFName.of("AcroForm")));
  const form = existing instanceof PDFDict ? existing : (out.context.obj({ Fields: [] }) as PDFDict);
  if (!(existing instanceof PDFDict)) out.catalog.set(PDFName.of("AcroForm"), out.context.register(form));
  let fields = lookup(out, form.get(PDFName.of("Fields")));
  if (!(fields instanceof PDFArray)) {
    fields = out.context.obj([]) as PDFArray;
    form.set(PDFName.of("Fields"), fields);
  }
  const list = fields as PDFArray;
  const names = new Set<string>();
  const listed = new Set<string>();
  for (let i = 0; i < list.size(); i++) {
    const r = list.get(i);
    listed.add(r.toString());
    const name = text(lookup(out, r) instanceof PDFDict ? (lookup(out, r) as PDFDict).get(PDFName.of("T")) : undefined);
    if (name) names.add(name);
  }
  let kept = 0;
  for (const { dict, ref } of roots.values()) {
    if (listed.has(ref.toString())) continue;
    if (!prune(out, dict, ref, widgets)) continue;
    const name = text(dict.get(PDFName.of("T")));
    if (name) {
      let unique = name;
      for (let n = 2; names.has(unique); n++) unique = `${name}_${n}`;
      if (unique !== name) dict.set(PDFName.of("T"), PDFHexString.fromText(unique));
      names.add(unique);
    }
    list.push(ref);
    kept++;
  }

  // Default appearance and resources (fonts) the fields refer to.
  for (const src of sources) {
    const srcForm = lookup(src, src.catalog.get(PDFName.of("AcroForm")));
    if (!(srcForm instanceof PDFDict)) continue;
    const copier = PDFObjectCopier.for(src.context, out.context);
    for (const key of ["DA", "Q", "NeedAppearances"]) {
      const v = srcForm.get(PDFName.of(key));
      if (v && !form.get(PDFName.of(key))) form.set(PDFName.of(key), copier.copy(v));
    }
    const srcDR = lookup(src, srcForm.get(PDFName.of("DR")));
    if (srcDR instanceof PDFDict) {
      let dr = lookup(out, form.get(PDFName.of("DR")));
      if (!(dr instanceof PDFDict)) {
        dr = out.context.obj({}) as PDFDict;
        form.set(PDFName.of("DR"), dr);
      }
      for (const [k, v] of srcDR.entries()) {
        const copied = lookup(out, copier.copy(v));
        const target = lookup(out, (dr as PDFDict).get(k));
        if (target instanceof PDFDict && copied instanceof PDFDict) {
          for (const [rk, rv] of copied.entries()) if (!target.get(rk)) target.set(rk, rv);
        } else if (!target) (dr as PDFDict).set(k, copier.copy(v));
      }
    }
  }
  return kept;
}

/** Bookmarks of `src` (up to a few levels deep), remapped through `map` (old page index → new), dropping ones whose page is gone. */
export function remapOutline(src: PDFDocument, map: (oldIndex: number) => number | undefined): OutlineItem[] {
  const walk = (items: OutlineItem[]): OutlineItem[] =>
    items.flatMap((item) => {
      const children = item.children ? walk(item.children) : [];
      const page = item.pageIndex >= 0 ? map(item.pageIndex) : undefined;
      if (page === undefined) {
        // Keep the kept children, pointing the group at its first one.
        if (!children.length) return [];
        return [{ title: item.title, pageIndex: children[0]!.pageIndex, children }];
      }
      return [{ title: item.title, pageIndex: page, ...(children.length ? { children } : {}) }];
    });
  return walk(readOutline(src, { depth: 6 }));
}
