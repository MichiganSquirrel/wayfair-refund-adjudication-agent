// Offline sanity check of the tool LOGIC (no API key / no LLM needed).
// Confirms the risk bands and FinOps numbers the demo will show.
import { assessRisk } from "./dist/tools/abuseModel.js";
import { CUSTOMERS, ORDERS, POLICY, RETURN_SHIPPING, PARTIAL_RATE } from "./dist/tools/refundData.js";

const feats = (c) => ({
  refund_count_30d: c.refund_count_30d,
  refund_rate: c.refund_rate,
  account_age_days: c.account_age_days,
  delivered_not_received_claims: c.delivered_not_received_claims,
  lifetime_value: c.lifetime_value,
});

console.log("=== ABUSE RISK per customer ===");
for (const id of ["C1001", "C1002", "C1003", "C1004", "C1005", "C1006"]) {
  const a = assessRisk(feats(CUSTOMERS[id]));
  console.log(
    `${id} ${CUSTOMERS[id].name.padEnd(14)} band=${a.risk_band.padEnd(6)} escalate=${String(a.recommend_escalate).padEnd(5)} | scorecard ${a.scorecard.score}/${a.scorecard.band} | model p=${a.model.abuse_probability}`,
  );
}

const round2 = (x) => Math.round(x * 100) / 100;
function price(o, cond) {
  const P = o.item.price, C = o.item.cogs, S = RETURN_SHIPPING[o.item.weight_class];
  const partial = round2(P * (PARTIAL_RATE[cond] || 0.3));
  return {
    full_refund: round2(P),
    partial_refund_keep: partial,
    return_refund: round2(P + S + 8 - C * 0.3),
    replacement: round2(C + S),
    store_credit: round2(P * 0.82),
  };
}

for (const [oid, cond] of [["ORD-5582", "damaged_on_arrival"], ["ORD-5540", "never_arrived"], ["ORD-5700", "damaged_on_arrival"]]) {
  const o = ORDERS[oid];
  const pr = price(o, cond);
  const opts = POLICY[cond].allowed_resolutions.map((k) => ({ option: k, cost: pr[k] })).sort((a, b) => a.cost - b.cost);
  const cap = POLICY[cond].auto_approve_cap_usd;
  console.log(`\n=== ${oid} ${o.item.name} ($${o.item.price}, ${o.item.weight_class}, ${cond}) ===`);
  console.log(`   cap=$${cap} exceeds=${o.item.price > cap}`);
  for (const x of opts) console.log(`   ${x.option.padEnd(20)} $${x.cost}`);
  console.log(`   -> recommended: ${opts[0].option} ($${opts[0].cost})`);
}
