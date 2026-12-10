## Three ways in

| | Hosted MCP server | npm package | HTTP API |
| --- | --- | --- | --- |
| For | AI assistants in the browser or on the desktop | AI agents, scripts and CI on your own computer | Any program that speaks HTTP |
| Address | `https://tools.harshalsawant.com/mcp` | `npx -y @c0d3h01/tools` | `https://tools.harshalsawant.com/api/v1` |
| Where files go | To Tools' server, in memory only, never stored | Nowhere: they stay on your computer | To Tools' server, in memory only, never stored |
| Limits | 10 MB a file, 20 MB a call, 30 calls a minute | None | 10 MB a file, 20 MB a call, 30 calls a minute |
| Tools | 26 | 35 | 26 |

No account or key is needed. Prefer the npm package for private or large files: it runs the same engine as this site, on your machine.

## Connect an AI assistant

Each tool appears to the assistant with its options and a description, so you can ask in plain words: "merge these two PDFs", "number the pages of report.pdf", "convert letter.docx to PDF".

### Claude

On claude.ai or in Claude Desktop, open **Settings → Connectors → Add custom connector**, name it Tools and paste:

```
https://tools.harshalsawant.com/mcp
```

In Claude Code, add the hosted server, or the local one to work on files in your project without uploading them:

```sh
claude mcp add --transport http tools https://tools.harshalsawant.com/mcp
claude mcp add tools-local -- npx -y @c0d3h01/tools mcp
```

### Cursor

Add to `~/.cursor/mcp.json`, or `.cursor/mcp.json` in a project:

```json
{
  "mcpServers": {
    "tools": { "url": "https://tools.harshalsawant.com/mcp" },
    "tools-local": { "command": "npx", "args": ["-y", "@c0d3h01/tools", "mcp"] }
  }
}
```

### VS Code

Add to `.vscode/mcp.json` in your workspace, or run **MCP: Add Server** from the command palette:

```json
{
  "servers": {
    "tools": { "type": "http", "url": "https://tools.harshalsawant.com/mcp" },
    "tools-local": { "type": "stdio", "command": "npx", "args": ["-y", "@c0d3h01/tools", "mcp"] }
  }
}
```

### Windsurf

Add to `~/.codeium/windsurf/mcp_config.json`:

```json
{
  "mcpServers": {
    "tools": { "serverUrl": "https://tools.harshalsawant.com/mcp" }
  }
}
```

### Codex CLI

Add to `~/.codex/config.toml`:

```toml
[mcp_servers.tools]
command = "npx"
args = ["-y", "@c0d3h01/tools", "mcp"]
```

### Any other client

Use the Streamable HTTP address `https://tools.harshalsawant.com/mcp`, or the stdio command `npx -y @c0d3h01/tools mcp`. The hosted server is stateless and speaks MCP 2026-07-28 as well as the earlier 2025 revisions.

How files are passed:

- **Hosted:** `{"url": "https://example.com/report.pdf"}` for a public file, or `{"name": "report.pdf", "base64": "…"}`. Results come back as embedded files.
- **Local:** `{"path": "/Users/me/report.pdf"}`. Results are written next to the first input, or to `outputDir`, and the tool returns their paths. Text results such as PDF to Markdown are also returned inline.

## Command line

Node 22 or later. Nothing to install with `npx`:

```sh
npx -y @c0d3h01/tools list
npx -y @c0d3h01/tools merge a.pdf b.pdf -o out
npx -y @c0d3h01/tools split report.pdf --mode each
npx -y @c0d3h01/tools word-to-pdf letter.docx
npx -y @c0d3h01/tools pdf-to-markdown paper.pdf --json
npx -y @c0d3h01/tools help watermark
```

Or install it once with `npm install -g @c0d3h01/tools` and run `tools …`. Options take the same names as the API, results never overwrite an existing file, and the exit code is 0 on success, 1 when a tool reports a problem and 2 for a usage mistake.

### In CI

```yaml
- name: Build the handbook PDF
  run: |
    npx -y @c0d3h01/tools word-to-pdf handbook.docx -o dist
    npx -y @c0d3h01/tools page-numbers dist/handbook.pdf -o dist/final
```

## HTTP API

Send files as multipart form fields named `file`, and options as fields of their own. The response is the result file (a ZIP when there are several). Add `?output=json` to get every file as Base64 with the report.

```sh
curl -F file=@a.pdf -F file=@b.pdf -o merged.pdf \
  https://tools.harshalsawant.com/api/v1/tools/merge

curl -F file=@report.pdf -F mode=each -o parts.zip \
  https://tools.harshalsawant.com/api/v1/tools/split
```

JSON works too, with files as Base64 or public URLs:

```js
const res = await fetch("https://tools.harshalsawant.com/api/v1/tools/page-numbers?output=json", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ files: ["https://example.com/report.pdf"], options: { position: "bc" } }),
});
const { files, report } = await res.json();
```

```python
import requests

with open("letter.docx", "rb") as f:
    r = requests.post("https://tools.harshalsawant.com/api/v1/tools/word-to-pdf", files={"file": f})
r.raise_for_status()
open("letter.pdf", "wb").write(r.content)
```

- `GET /api/v1/tools` lists every tool with its options as JSON Schema.
- `GET /api/v1/openapi.json` is an OpenAPI 3.1 description for Postman, n8n, Zapier, GPT Actions or a client generator.
- Errors are JSON, `{"error": {"code": "…", "message": "…"}}`, with a message that says what to change. 429 means slow down; `Retry-After` says for how long.

## Privacy and fair use

- Files sent to the hosted server or the API are held in memory for the length of the request and discarded with the response. They are not written to disk, cached or logged, and neither are their names.
- Calls are rate limited per IP address so that one client cannot crowd out others. For heavy or private work, use the npm package: it has no limits and sends nothing.
- The [privacy policy](/privacy/) covers the details, and the [acceptable use policy](/acceptable-use/) applies.
