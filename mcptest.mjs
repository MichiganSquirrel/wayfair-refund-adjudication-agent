// Exercises the REAL MCP tool layer (spawns dist/tools/refund.js over stdio and calls
// each tool) WITHOUT any API key or LLM. Validates everything except the agent's
// reasoning. Run after `npm run build`:  node mcptest.mjs
import { McpManager } from "./dist/mcp/client.js";
import { builtinTools } from "./dist/tools/index.js";

const mcp = new McpManager();
await mcp.connectAll(builtinTools(process.cwd()));
console.log("connected tools:", mcp.getTools().map((t) => t.qualifiedName).join(", "), "\n");

async function call(name, args) {
  try {
    const r = await mcp.callTool(name, args);
    const txt = Array.isArray(r) ? r.map((c) => c?.text ?? JSON.stringify(c)).join("") : JSON.stringify(r);
    console.log(`→ ${name}(${JSON.stringify(args)})\n${txt}\n`);
  } catch (e) {
    console.log(`✗ ${name} ERROR: ${e.message}\n`);
  }
}

await call("refund__get_order", { order_id: "ORD-5582" });
await call("refund__get_customer_history", { customer_id: "C1005" });
await call("refund__verify_image", { evidence_ref: "photo_sofa_ai" });
await call("refund__assess_refund_risk", { customer_id: "C1005" });
await call("refund__get_resolution_options", { order_id: "ORD-5582", condition: "damaged_on_arrival" });
await call("refund__record_decision", { order_id: "ORD-5582", customer_id: "C1003", outcome: "auto_resolved", resolution: "partial_refund_keep", refund_amount_usd: 24, rationale: "MCP self-test row" });

await mcp.close();
process.exit(0);
