#!/usr/bin/env bash
# Run every demo claim through the headless adjudicator.
# Needs SUBCONSCIOUS_API_KEY in .env (or exported). Build first: npm run build
#   bash run-demo.sh
cd "$(dirname "$0")"
CLAIMS=(
  "Adjudicate a refund: customer C1003, order ORD-5582. The customer says their floor lamp arrived with a cracked base and uploaded a photo, evidence ref photo_lamp_01."
  "Adjudicate: customer C1002, order ORD-5540. The customer says their wall clock never arrived."
  "Adjudicate: customer C1004, order ORD-5611. The customer says the area rug never arrived and wants a refund."
  "Adjudicate: customer C1006, order ORD-5630. Customer says the sofa cover arrived damaged, photo evidence ref photo_sofa_ai."
  "Adjudicate: customer C1005, order ORD-5655. Customer says the nightstand is defective, evidence ref photo_nightstand_01."
  "Adjudicate: customer C1001, order ORD-5700. Customer says the sectional sofa arrived damaged, evidence ref photo_sofa_freight_01."
)
i=1
for c in "${CLAIMS[@]}"; do
  echo "═══════════════════════════ SCENARIO $i ═══════════════════════════"
  node dist/index.js adjudicate "$c" || true
  echo
  i=$((i + 1))
done
echo "──────────── audit log: decisions.jsonl ────────────"
cat decisions.jsonl 2>/dev/null || echo "(empty)"
