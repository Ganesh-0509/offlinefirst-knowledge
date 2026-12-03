# OfflineFirst Kiro Power

Packages the project's MCP server and bundle rules so they can be installed into Kiro.

## Contents

| File | Purpose |
| --- | --- |
| `POWER.md` | Metadata, what the power does, when to use it |
| `mcp.json` | Wires `node .kiro/mcp/offlinefirst-mcp.mjs` as the `offlinefirst` server |
| `steering/bundle-contract.md` | Bundle, chunking, SVG and budget rules |

## Install

From the repository root:

```
kiro-cli powers install ./powers/offlinefirst
```

Uninstall with `kiro-cli powers uninstall offlinefirst`.

## Notes

- The MCP path is relative to the repository root, and the server is the same file the project already registers in `.kiro/settings/mcp.json`.
- `steering/bundle-contract.md` mirrors `.kiro/skills/offlinefirst-bundle-contract/SKILL.md`. Update both together.
