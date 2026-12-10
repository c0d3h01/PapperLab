import type { APIRoute } from "astro";
import { GROUPS, GROUP_MAP, POPULAR_TOOLS, TOOLS, toolHref } from "~/catalog/tools";
import type { Tool } from "~/catalog/types";
import type { SearchIndex } from "~/lib/search";

/*
 * The search panel's data, prerendered once and fetched on first use, so
 * the tool list isn't repeated as props in every page's HTML.
 */
const KINDS: [RegExp, string][] = [
  [/pdf/, "PDF"],
  [/image|jpe?g|png/, "Images"],
  [/docx/, "Word"],
  [/pptx/, "PowerPoint"],
  [/xlsx|csv/, "Excel or CSV"],
  [/html/, "HTML"],
];

function inputLabel(t: Tool): string {
  if (t.maxFiles === 0) return "Text";
  const kinds = KINDS.filter(([re]) => re.test(t.accept)).map(([, k]) => k);
  const label = kinds.length ? kinds.join(", ") : t.accept ? "A file" : "Any file";
  if (!t.allowNoInput) return label;
  return t.fields.some((f) => f.key === "url") ? `${label}, or a web address` : `${label}, or pasted text`;
}

export const GET: APIRoute = () => {
  const index: SearchIndex = {
    groups: GROUPS.map((g) => ({ id: g.id, name: g.name, label: g.label, count: TOOLS.filter((t) => t.group === g.id).length })),
    popular: POPULAR_TOOLS.map((t) => t.id),
    tools: TOOLS.map((t) => ({
      id: t.id,
      href: toolHref(t.id),
      name: t.name,
      tagline: t.tagline,
      description: t.description,
      group: t.group,
      groupName: GROUP_MAP[t.group].name,
      icon: t.icon,
      runtime: t.runtime,
      keywords: [t.short, ...t.keywords].join(" ").toLowerCase(),
      input: inputLabel(t),
      files: t.maxFiles === 0 ? 0 : t.multiple ? t.maxFiles : 1,
      outputs: t.outputs,
    })),
  };
  return new Response(JSON.stringify(index), { headers: { "Content-Type": "application/json; charset=utf-8" } });
};
