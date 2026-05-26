// 👉 THE REFUND ADJUDICATION TOOLSET — one MCP server, six tools.
//
// The agent (see src/prompt.ts for its SOP) calls these to: read the order &
// customer, verify photo evidence, score abuse risk, price the resolution options
// (FinOps), and log every decision. All in-process over stdio — no network, no tunnel.
//
// Rule for this file: never console.log — stdin/stdout IS the MCP channel. Use
// console.error to debug.

import { appendFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { assessRisk, type RiskFeatures } from "./abuseModel.js";
import {
  CUSTOMERS,
  EVIDENCE,
  ORDERS,
  PARTIAL_RATE,
  POLICY,
  RETURN_SHIPPING,
  type Condition,
  type Order,
} from "./refundData.js";

const HERE = dirname(fileURLToPath(import.meta.url));
// dist/tools/refund.js OR src/tools/refund.ts -> project root either way.
const LOG_PATH = resolve(HERE, "..", "..", "decisions.jsonl");

const text = (value: unknown) => ({
  content: [{ type: "text" as const, text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }],
});
const round2 = (x: number) => Math.round(x * 100) / 100;

const CONDITIONS = ["damaged_on_arrival", "defective", "not_as_described", "changed_mind", "never_arrived"] as const;

const server = new McpServer({ name: "refund", version: "1.0.0" });

// 1) Order + carrier facts the agent reasons over (incl. the conflict signal).
server.registerTool(
  "get_order",
  {
    description: "Look up an order: item, price, size, and CARRIER delivery status (delivered/in_transit/lost) plus whether a signature was captured. Use the carrier status to detect conflicts with the customer's claim.",
    inputSchema: { order_id: z.string().describe("e.g. 'ORD-5582'") },
  },
  async ({ order_id }) => {
    const o = ORDERS[order_id];
    if (!o) return text(`No order found with id "${order_id}".`);
    return text(o);
  },
);

// 2) Customer history — the raw signals behind the abuse score.
server.registerTool(
  "get_customer_history",
  {
    description: "Look up a customer's account history: age, lifetime orders/value, refund counts & rate, and prior 'never arrived' claims and abuse flags.",
    inputSchema: { customer_id: z.string().describe("e.g. 'C1003'") },
  },
  async ({ customer_id }) => {
    const c = CUSTOMERS[customer_id];
    if (!c) return text(`No customer found with id "${customer_id}".`);
    return text(c);
  },
);

// 3) Evidence authenticity (mock forensics; prod = C2PA + a real detector).
server.registerTool(
  "verify_image",
  {
    description: "Run forensic checks on an uploaded photo by its evidence ref. Returns AI-generation likelihood, manipulation score, and a verdict. If likely AI-generated or manipulated, the claim must be escalated to a human.",
    inputSchema: { evidence_ref: z.string().describe("e.g. 'photo_lamp_01'") },
  },
  async ({ evidence_ref }) => {
    const e = EVIDENCE[evidence_ref];
    if (!e) return text(`No evidence found with ref "${evidence_ref}".`);
    const suspect = e.ai_generated_likelihood >= 0.5 || e.manipulation_score >= 0.5;
    return text({ ...e, verdict: suspect ? "SUSPECT — likely AI-generated or manipulated" : "AUTHENTIC — consistent with a real photo", escalate: suspect });
  },
);

// 4) Abuse risk = explainable scorecard + learned tree (see abuseModel.ts).
server.registerTool(
  "assess_refund_risk",
  {
    description: "Score the customer's refund-abuse risk. Returns a transparent scorecard (score + reasons), a learned-model probability with its decision path, a fused risk_band (LOW/MEDIUM/HIGH), and recommend_escalate. Escalate to a human if risk_band is HIGH.",
    inputSchema: { customer_id: z.string().describe("e.g. 'C1003'") },
  },
  async ({ customer_id }) => {
    const c = CUSTOMERS[customer_id];
    if (!c) return text(`No customer found with id "${customer_id}".`);
    const f: RiskFeatures = {
      refund_count_30d: c.refund_count_30d,
      refund_rate: c.refund_rate,
      account_age_days: c.account_age_days,
      delivered_not_received_claims: c.delivered_not_received_claims,
      lifetime_value: c.lifetime_value,
    };
    return text({ customer_id, ...assessRisk(f) });
  },
);

// 5) FinOps — price every policy-allowed resolution and recommend the cheapest fair one.
server.registerTool(
  "get_resolution_options",
  {
    description: "For a given order and claim condition, return every policy-allowed resolution WITH Wayfair's expected cost, the auto-approve cap, and the recommended (lowest-cost, customer-fair) option. Bulky-item returns are often costlier than the item, so keep-item options may win. If max_exposure exceeds the auto-approve cap, escalate.",
    inputSchema: {
      order_id: z.string().describe("e.g. 'ORD-5582'"),
      condition: z.enum(CONDITIONS).describe("the claim reason"),
    },
  },
  async ({ order_id, condition }) => {
    const o = ORDERS[order_id];
    if (!o) return text(`No order found with id "${order_id}".`);
    const pol = POLICY[condition as Condition];
    const priced = priceResolutions(o, condition as Condition);
    const options = pol.allowed_resolutions
      .filter((k) => priced[k])
      .map((k) => ({ option: k, ...priced[k] }))
      .sort((a, b) => a.wayfair_cost - b.wayfair_cost);
    const exceeds = o.item.price > pol.auto_approve_cap_usd;
    return text({
      order_id,
      condition,
      item: o.item.name,
      paid_usd: o.item.price,
      return_shipping_usd: RETURN_SHIPPING[o.item.weight_class],
      auto_approve_cap_usd: pol.auto_approve_cap_usd,
      max_exposure_usd: o.item.price,
      exceeds_auto_approve_cap: exceeds,
      options,
      recommended: exceeds ? null : options[0],
      policy_note: pol.note,
    });
  },
);

// 6) Audit log — every decision (auto-resolved OR escalated) is recorded for the DS team.
server.registerTool(
  "record_decision",
  {
    description: "Record the final adjudication to the audit log (decisions.jsonl) for the DS team. ALWAYS call this exactly once before your final answer — for both auto-resolved and escalated cases.",
    inputSchema: {
      order_id: z.string(),
      customer_id: z.string(),
      outcome: z.enum(["auto_resolved", "escalated_to_human"]),
      resolution: z.string().optional().describe("e.g. 'partial_refund_keep' — omit when escalating"),
      refund_amount_usd: z.number().optional().describe("dollar amount granted, if any"),
      rationale: z.string().describe("the reasons + (for auto-resolve) the cost saved vs the next option"),
    },
  },
  async (args) => {
    const record = { ts: new Date().toISOString(), ...args };
    try {
      await appendFile(LOG_PATH, JSON.stringify(record) + "\n", "utf-8");
    } catch (err) {
      console.error("record_decision: append failed:", err);
    }
    return text({ logged: true, log_path: LOG_PATH, record });
  },
);

// --- FinOps cost model ------------------------------------------------------
// Cost to Wayfair = cash out + value lost − value recovered. Keep-item options
// skip return logistics entirely; store credit is discounted (retained margin).
function priceResolutions(o: Order, condition: Condition): Record<string, { customer_gets: string; wayfair_cost: number; breakdown: string }> {
  const P = o.item.price;
  const C = o.item.cogs;
  const S = RETURN_SHIPPING[o.item.weight_class];
  const partial = round2(P * (PARTIAL_RATE[condition] || 0.3));
  return {
    full_refund: { customer_gets: `$${P} cash refund, keeps item`, wayfair_cost: round2(P), breakdown: `refund $${P}; no return logistics` },
    partial_refund_keep: { customer_gets: `$${partial} partial refund, keeps item`, wayfair_cost: partial, breakdown: `partial refund $${partial}; no return logistics` },
    return_refund: { customer_gets: `$${P} refund after returning item`, wayfair_cost: round2(P + S + 8 - C * 0.3), breakdown: `refund $${P} + return ship $${S} + inspect $8 − salvage $${round2(C * 0.3)}` },
    replacement: { customer_gets: `new replacement unit shipped`, wayfair_cost: round2(C + S), breakdown: `COGS $${C} + outbound ship $${S}` },
    store_credit: { customer_gets: `$${P} store credit`, wayfair_cost: round2(P * 0.82), breakdown: `$${P} credit × 0.82 (retained margin / breakage)` },
  };
}

await server.connect(new StdioServerTransport());
