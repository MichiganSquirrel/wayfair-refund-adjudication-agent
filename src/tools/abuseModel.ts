// 👉 ABUSE RISK = scorecard (explainable) + learned tree (the swappable model).
//
// Two scorers, on purpose:
//   • scorecard()   — hand-written weighted rules. Transparent, audit-friendly,
//                     always gives the customer/agent a plain-language "why".
//   • treeProbability() — a depth-3 CART trained in train_abuse_model.py and
//                     imported as data (abuseTree.ts). The DS team retrains and
//                     regenerates that file; NOTHING here changes. That's the
//                     "interface" — model in, code stable.
// assessRisk() fuses them and recommends escalation if EITHER fires high.

import { ABUSE_MODEL_META, ABUSE_TREE } from "./abuseTree.js";

export interface RiskFeatures {
  refund_count_30d: number;
  refund_rate: number;
  account_age_days: number;
  delivered_not_received_claims: number;
  lifetime_value: number;
}

type Band = "LOW" | "MEDIUM" | "HIGH";

type TreeNode =
  | { leaf: number; n: number }
  | { feature: string; threshold: number; left: TreeNode; right: TreeNode };

function bandFromProb(p: number): Band {
  return p >= 0.6 ? "HIGH" : p >= 0.3 ? "MEDIUM" : "LOW";
}

/** Walk the learned tree, recording the path so the decision is auditable. */
export function treeProbability(f: RiskFeatures): { abuse_probability: number; band: Band; decision_path: string[] } {
  let node = ABUSE_TREE as unknown as TreeNode;
  const path: string[] = [];
  while (!("leaf" in node)) {
    const v = (f as unknown as Record<string, number>)[node.feature];
    if (v <= node.threshold) {
      path.push(`${node.feature} <= ${node.threshold}`);
      node = node.left;
    } else {
      path.push(`${node.feature} > ${node.threshold}`);
      node = node.right;
    }
  }
  return { abuse_probability: node.leaf, band: bandFromProb(node.leaf), decision_path: path };
}

/** Transparent weighted scorecard. Returns score, band, and the reasons that fired. */
export function scorecard(f: RiskFeatures): { score: number; band: Band; reasons: string[] } {
  let score = 0;
  const reasons: string[] = [];
  const add = (pts: number, why: string) => {
    score += pts;
    reasons.push(`${why} (${pts >= 0 ? "+" : ""}${pts})`);
  };

  if (f.refund_count_30d >= 2) add(Math.min(40, (f.refund_count_30d - 1) * 20), `${f.refund_count_30d} refunds in the last 30 days`);
  if (f.refund_rate >= 0.5) add(35, `refund rate ${Math.round(f.refund_rate * 100)}% — very high`);
  else if (f.refund_rate >= 0.3) add(20, `refund rate ${Math.round(f.refund_rate * 100)}% — elevated`);
  if (f.delivered_not_received_claims >= 2) add(Math.min(45, f.delivered_not_received_claims * 18), `${f.delivered_not_received_claims} prior "item never arrived" claims`);
  if (f.account_age_days < 60) add(15, `account only ${f.account_age_days} days old`);
  if (f.lifetime_value >= 1500) add(-10, `high lifetime value $${Math.round(f.lifetime_value)} — trusted customer`);

  score = Math.max(0, score);
  const band: Band = score >= 60 ? "HIGH" : score >= 30 ? "MEDIUM" : "LOW";
  return { score, band, reasons: reasons.length ? reasons : ["no elevated-risk signals"] };
}

const worst = (a: Band, b: Band): Band => {
  const rank: Record<Band, number> = { LOW: 0, MEDIUM: 1, HIGH: 2 };
  return rank[a] >= rank[b] ? a : b;
};

/** Fuse scorecard + model into one verdict for the agent. */
export function assessRisk(f: RiskFeatures) {
  const sc = scorecard(f);
  const tree = treeProbability(f);
  const risk_band = worst(sc.band, tree.band);
  return {
    risk_band,
    recommend_escalate: risk_band === "HIGH",
    scorecard: sc,
    model: { ...tree, meta: ABUSE_MODEL_META },
  };
}
