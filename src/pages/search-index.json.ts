import type { APIRoute } from "astro";
import { GROUPS, GROUP_MAP, POPULAR_TOOLS, TOOLS, toolHref } from "~/catalog/tools";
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

function inputLabel(accept: string, allowNoInput: boolean): string {
  const kinds = KINDS.filter(([re]) => re.test(accept)).map(([, k]) => k);
  const label = kinds.length ? kinds.join(", ") : "A file";
  return allowNoInput ? `${label}, or a web address` : label;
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
      input: inputLabel(t.accept, t.allowNoInput),
      files: t.allowNoInput && !t.accept ? 0 : t.multiple ? t.maxFiles : 1,
      outputs: t.outputs,
    })),
  };
  return new Response(JSON.stringify(index), { headers: { "Content-Type": "application/json; charset=utf-8" } });
};
