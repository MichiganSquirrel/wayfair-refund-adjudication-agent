// `sub adjudicate "<claim>"` — run ONE refund claim headlessly and print the agent's
// tool trace + final decision. Same wiring as the chat command, minus the Ink UI, so
// it's scriptable (great for demos and for piping every scenario in DEMO.md).

import type { Command } from "commander";
import { type AgentEvent, runAgent } from "../agent/loop.js";
import { createClient } from "../lib/client.js";
import { getConfig } from "../lib/config.js";
import { McpManager } from "../mcp/client.js";
import { builtinTools } from "../tools/index.js";

export function registerAdjudicate(program: Command): void {
  program
    .command("adjudicate")
    .description("adjudicate a single refund claim, headless — prints the tool trace + decision")
    .argument("<claim>", 'the claim, e.g. "customer C1003, order ORD-5582, lamp arrived cracked, evidence photo_lamp_01"')
    .option("--model <model>", "override the configured model")
    .option("--thinking", "enable extended thinking")
    .action(async (claim: string, opts: { model?: string; thinking?: boolean }) => {
      const config = getConfig();
      const client = createClient(config); // throws a friendly error if no API key
      const model = opts.model ?? config.model;
      const enableThinking = Boolean(opts.thinking) || config.enableThinking;

      const mcp = new McpManager();
      await mcp.connectAll(builtinTools(process.cwd()));

      const out = (s: string) => process.stdout.write(s + "\n");
      out(`\n🧾  CLAIM: ${claim}`);
      out(`🔌  tools: ${mcp.getTools().map((t) => t.qualifiedName).join(", ")}\n`);

      const onEvent = (e: AgentEvent) => {
        if (e.type === "tool_call") out(`  → ${e.tool}(${JSON.stringify(e.args)})`);
        else if (e.type === "tool_result") out(`  ← ${preview(e.result)}`);
        else if (e.type === "tool_error") out(`  ✗ ${e.tool} ERROR: ${e.error}`);
        else if (e.type === "final") out(`\n✅  DECISION\n${e.content}`);
        else if (e.type === "error") out(`\n❌  ${e.error}`);
      };

      try {
        await runAgent({ client, mcp, model, userMessage: claim, history: [], enableThinking, onEvent });
      } catch (err) {
        out(`\n❌  ${err instanceof Error ? err.message : String(err)}`);
        process.exitCode = 1;
      } finally {
        await mcp.close();
      }
    });
}

function preview(result: unknown): string {
  let s: string;
  if (Array.isArray(result)) s = result.map((c) => (c && typeof c === "object" && "text" in c ? String((c as { text: unknown }).text) : JSON.stringify(c))).join(" ");
  else s = typeof result === "string" ? result : JSON.stringify(result);
  s = s.replace(/\s+/g, " ").trim();
  return s.length > 360 ? s.slice(0, 360) + "…" : s;
}
