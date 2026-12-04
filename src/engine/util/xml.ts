// A small, non-validating XML parser for Office Open XML parts. Web Workers
// have no DOMParser, and this keeps the converters testable in Node.

export interface XNode {
  name: string;
  attrs: Record<string, string>;
  children: Array<XNode | string>;
}

const ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

export function decodeEntities(s: string): string {
  if (!s.includes("&")) return s;
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e] ?? m;
  });
}

export function parseXml(xml: string): XNode {
  const root: XNode = { name: "#document", attrs: {}, children: [] };
  const stack: XNode[] = [root];
  let i = 0;
  const n = xml.length;
  while (i < n) {
    const lt = xml.indexOf("<", i);
    if (lt === -1) {
      pushText(stack, xml.slice(i));
      break;
    }
    if (lt > i) pushText(stack, xml.slice(i, lt));
    if (xml.startsWith("<!--", lt)) {
      const end = xml.indexOf("-->", lt + 4);
      i = end === -1 ? n : end + 3;
    } else if (xml.startsWith("<![CDATA[", lt)) {
      const end = xml.indexOf("]]>", lt + 9);
      stack[stack.length - 1]!.children.push(xml.slice(lt + 9, end === -1 ? n : end));
      i = end === -1 ? n : end + 3;
    } else if (xml[lt + 1] === "?" || xml[lt + 1] === "!") {
      const end = xml.indexOf(">", lt);
      i = end === -1 ? n : end + 1;
    } else if (xml[lt + 1] === "/") {
      const end = xml.indexOf(">", lt);
      const name = xml.slice(lt + 2, end).trim();
      // Pop to the matching element; tolerate stray end tags.
      for (let k = stack.length - 1; k > 0; k--) {
        if (stack[k]!.name === name) {
          stack.length = k;
          break;
        }
      }
      i = end === -1 ? n : end + 1;
    } else {
      // Start tag: scan to the closing ">" outside quoted attribute values.
      let j = lt + 1;
      let quote = "";
      for (; j < n; j++) {
        const c = xml[j];
        if (quote) {
          if (c === quote) quote = "";
        } else if (c === '"' || c === "'") quote = c;
        else if (c === ">") break;
      }
      let body = xml.slice(lt + 1, j);
      const selfClosing = body.endsWith("/");
      if (selfClosing) body = body.slice(0, -1);
      const sp = body.search(/\s/);
      const name = sp === -1 ? body : body.slice(0, sp);
      const node: XNode = { name, attrs: {}, children: [] };
      if (sp !== -1) {
        const re = /([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
        let m: RegExpExecArray | null;
        const rest = body.slice(sp);
        while ((m = re.exec(rest))) node.attrs[m[1]!] = decodeEntities(m[3] ?? m[4] ?? "");
      }
      stack[stack.length - 1]!.children.push(node);
      if (!selfClosing) stack.push(node);
      i = j + 1;
    }
  }
  return root;
}

function pushText(stack: XNode[], raw: string) {
  if (!raw) return;
  stack[stack.length - 1]!.children.push(decodeEntities(raw));
}

const local = (name: string) => name.slice(name.indexOf(":") + 1);

/** Matches by qualified name ("w:p") or by local name when given without a prefix. */
function matches(node: XNode, name: string): boolean {
  return name.includes(":") ? node.name === name : local(node.name) === name;
}

export function children(node: XNode | undefined, name?: string): XNode[] {
  if (!node) return [];
  return node.children.filter((c): c is XNode => typeof c !== "string" && (!name || matches(c, name)));
}

export function child(node: XNode | undefined, name: string): XNode | undefined {
  return node?.children.find((c): c is XNode => typeof c !== "string" && matches(c, name));
}

/** Depth-first search for descendants with this name (not descending into matches). */
export function descendants(node: XNode | undefined, name: string, out: XNode[] = []): XNode[] {
  if (!node) return out;
  for (const c of node.children) {
    if (typeof c === "string") continue;
    if (matches(c, name)) out.push(c);
    else descendants(c, name, out);
  }
  return out;
}

export function path(node: XNode | undefined, ...names: string[]): XNode | undefined {
  let cur = node;
  for (const n of names) cur = child(cur, n);
  return cur;
}

export function text(node: XNode | undefined): string {
  if (!node) return "";
  return node.children.map((c) => (typeof c === "string" ? c : text(c))).join("");
}

export function attr(node: XNode | undefined, name: string): string | undefined {
  if (!node) return undefined;
  if (name in node.attrs) return node.attrs[name];
  const key = Object.keys(node.attrs).find((k) => local(k) === name);
  return key ? node.attrs[key] : undefined;
}

export function escapeXml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    // Characters not allowed in XML 1.0.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, "");
}
