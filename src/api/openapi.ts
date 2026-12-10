import type { Tool } from "../catalog/types";
import { fieldSchema, fileSchema } from "./schema";

/*
 * OpenAPI 3.1 description of the hosted HTTP API, generated from the
 * catalog so it never drifts from the tools. Import it into Postman,
 * Insomnia, n8n, Zapier, GPT Actions or a client generator.
 */

export function openapi(tools: Tool[], version: string, server: string): Record<string, unknown> {
  const paths: Record<string, unknown> = {
    "/tools": {
      get: {
        operationId: "listTools",
        summary: "List the tools and their options",
        responses: { "200": { description: "Every tool the API offers.", content: { "application/json": {} } } },
      },
    },
  };
  for (const tool of tools) {
    const options: Record<string, unknown> = {};
    for (const f of tool.fields) if (f.type !== "asset") options[f.key] = fieldSchema(f, tool);
    const assets = tool.fields.filter((f) => f.type === "asset");
    const multipart: Record<string, unknown> = {
      ...(tool.maxFiles > 0
        ? { file: { type: "array", items: { type: "string", format: "binary" }, description: `Input file${tool.maxFiles > 1 ? "s, in order (repeat the field)" : ""}. ${tool.accept ? `Accepted: ${tool.accept}.` : ""}` } }
        : {}),
      ...Object.fromEntries(assets.map((f) => [f.key, { type: "string", format: "binary", description: f.label }])),
      ...Object.fromEntries(Object.entries(options).map(([k, s]) => [k, { ...(s as object), type: (s as { type: string }).type === "array" ? "string" : (s as { type: string }).type }])),
    };
    paths[`/tools/${tool.id}`] = {
      post: {
        operationId: camel(tool.id),
        summary: tool.name,
        description: `${tool.description}\n\nBy default the response is the result file itself (a ZIP when there are several). Add ?output=json to get every file as Base64 with the report.`,
        tags: [tool.group],
        parameters: [
          { name: "output", in: "query", required: false, schema: { type: "string", enum: ["file", "json"], default: "file" } },
        ],
        requestBody: {
          required: !tool.allowNoInput,
          content: {
            "multipart/form-data": { schema: { type: "object", properties: multipart } },
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  ...(tool.maxFiles > 0 ? { files: { type: "array", items: fileSchema("hosted", tool.accept), maxItems: tool.maxFiles } } : {}),
                  ...Object.fromEntries(assets.map((f) => [f.key, fileSchema("hosted", f.accept)])),
                  options: { type: "object", properties: options, additionalProperties: false },
                },
              },
            },
          },
        },
        responses: {
          "200": {
            description: "The result.",
            content: { "application/octet-stream": { schema: { type: "string", format: "binary" } }, "application/json": { schema: { $ref: "#/components/schemas/Result" } } },
          },
          "400": { $ref: "#/components/responses/Error" },
          "413": { $ref: "#/components/responses/Error" },
          "422": { $ref: "#/components/responses/Error" },
          "429": { $ref: "#/components/responses/Error" },
        },
      },
    };
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "Tools API",
      version,
      description:
        "PDF, Office and file tools over HTTP. Files are processed in memory and never stored. No key is needed; calls are rate limited per client. The same tools run offline with the npm package @c0d3h01/tools.",
    },
    servers: [{ url: `${server}/api/v1` }],
    paths,
    components: {
      schemas: {
        Result: {
          type: "object",
          properties: {
            tool: { type: "string" },
            files: { type: "array", items: { type: "object", properties: { name: { type: "string" }, type: { type: "string" }, size: { type: "integer" }, base64: { type: "string" } } } },
            report: { type: "array", items: { type: "object", properties: { label: { type: "string" }, value: { type: "string" } } } },
            text: { type: "string" },
            data: {},
          },
        },
        Error: {
          type: "object",
          properties: { error: { type: "object", properties: { code: { type: "string" }, message: { type: "string" } } } },
        },
      },
      responses: {
        Error: { description: "A problem you can fix; the message says how.", content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } },
      },
    },
  };
}

const camel = (id: string) => id.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase());
