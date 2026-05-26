// 👉 THE AGENT'S TOOLS LIVE HERE — this one list is everything the agent can do.
//
// To add a tool:
//   • local: write a server in this folder (copy weather.ts), then add a line below.
//   • hosted: add a `serverFromUrl(...)` line (import it from ../lib/servers.js).
// Rebuild (or `npm run dev`) and it's live.

import { bundledToolServer, type McpServer } from "../lib/servers.js";

/** Every tool server the agent connects to. `dir` is the folder filesystem can touch. */
export function builtinTools(dir: string): McpServer[] {
  return [
    bundledToolServer("filesystem", "filesystem", [dir]), // → src/tools/filesystem.ts (kept, unused by the refund SOP)
    bundledToolServer("refund", "refund"), //                 → src/tools/refund.ts  (Refund Adjudication toolset)
  ];
}
