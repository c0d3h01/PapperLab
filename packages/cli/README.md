# @c0d3h01/tools

PDF, Office and file tools for the command line and AI agents. The same engine as [tools.harshalsawant.com](https://tools.harshalsawant.com), running on your computer: files never leave it.

Node 22 or later.

## Command line

```sh
npx -y @c0d3h01/tools list
npx -y @c0d3h01/tools merge a.pdf b.pdf -o out
npx -y @c0d3h01/tools split report.pdf --mode each
npx -y @c0d3h01/tools word-to-pdf letter.docx
npx -y @c0d3h01/tools pdf-to-markdown paper.pdf --json
npx -y @c0d3h01/tools help watermark
```

Results never overwrite an existing file. Exit codes: 0 success, 1 the tool reported a problem, 2 a usage mistake.

## MCP server

`tools mcp` serves every tool over MCP on stdio. Pass files as `{"path": "/abs/file.pdf"}`; results are written next to the first input, or to `outputDir`, and their paths are returned.

```sh
claude mcp add tools -- npx -y @c0d3h01/tools mcp
```

```json
{ "mcpServers": { "tools": { "command": "npx", "args": ["-y", "@c0d3h01/tools", "mcp"] } } }
```

Setup for other clients, the hosted MCP server and the HTTP API: [tools.harshalsawant.com/developers](https://tools.harshalsawant.com/developers/).

## Network use

None for your files. The first time a document needs non-Latin glyphs (Devanagari, Arabic, CJK), the matching Noto font is downloaded from tools.harshalsawant.com and cached in `~/.cache/tools/fonts`.

## License

Apache-2.0
