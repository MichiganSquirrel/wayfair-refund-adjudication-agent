# Wayfair Refund Adjudication Agent — Demo Script

An autonomous agent (Subconscious `tim-qwen3.6-27b`, client-side ReAct loop) that
adjudicates refund claims: fair to the customer, lowest cost to Wayfair, and escalates
to a human when the rules require it. Six in-process MCP tools, one explainable
scorecard + a learned decision tree, full audit log.

## Run

```bash
cd hack-cli-starter
echo 'SUBCONSCIOUS_API_KEY=YOUR_KEY' > .env     # or: export SUBCONSCIOUS_API_KEY=...
npm run dev                                      # fast path (tsx, no build step)
# or: npm run build && npm link && sub
```

Then paste a claim below at the `›` prompt. Watch the `→ tool` / `← result` lines —
that's the agent reading the order, checking evidence, scoring risk, pricing options,
and logging the decision. Every run appends to `decisions.jsonl`.

## The five demo claims (one per code path)

**1 — FinOps win (auto-resolve, keep the item).** ⭐ lead with this
> Adjudicate a refund: customer C1003, order ORD-5582. The customer says their floor lamp arrived with a cracked base and uploaded a photo, evidence ref photo_lamp_01.

Low risk, authentic photo. Returning a $59.99 *oversized* lamp costs ~$85 in freight →
the agent grants a **$24 partial refund + lets them keep it**, cheaper than every other
option and fine for the customer. *This is the FinOps thesis in one screen.*

**2 — Lost small parcel (auto-resolve, replacement/refund).**
> Adjudicate: customer C1002, order ORD-5540. The customer says their wall clock never arrived.

Carrier status is `lost` (no conflict). Small parcel → cheapest fair option auto-approved.

**3 — Delivery conflict → escalate.**
> Adjudicate: customer C1004, order ORD-5611. The customer says the area rug never arrived and wants a refund.

Carrier shows `delivered` **with a signature** but the customer says it never came →
data conflict → human handoff (possible porch theft / claim issue), not auto-resolved.

**4 — Fake/AI photo → escalate.**
> Adjudicate: customer C1006, order ORD-5630. Customer says the sofa cover arrived damaged, photo evidence ref photo_sofa_ai.

`verify_image` flags no EXIF + diffusion artifacts (SUSPECT) → escalate for fraud review.

**5 — High abuse pattern → escalate.**
> Adjudicate: customer C1005, order ORD-5655. Customer says the nightstand is defective, evidence ref photo_nightstand_01.

4 refunds in 30 days, 60% refund rate, 38-day-old account, 3 prior "never arrived"
claims → scorecard + model both say HIGH → escalate even though the photo looks real.

**(Bonus) 6 — Over the auto-approve cap → escalate.**
> Adjudicate: customer C1001, order ORD-5700. Customer says the sectional sofa arrived damaged, evidence ref photo_sofa_freight_01.

Great customer, real photo — but $1,299 exceeds the $200 auto-approve cap → human signs
off on the big-ticket payout. Shows the FinOps guardrail.

## Talking points (60 sec)

- **One thesis:** don't ask "how much to refund" — ask "which resolution is cheapest while
  keeping the customer whole." For bulky goods, keep-item beats return shipping. (Claim 1.)
- **Three escalation triggers, not one:** data conflict, suspect evidence, and abuse risk —
  plus a dollar cap. Humans see only the cases that need them. (Claims 3–6.)
- **Explainable + improvable:** a transparent scorecard gives every decision a "why"; a
  depth-3 tree (trained in `train_abuse_model.py`) gives a probability. The DS team retrains
  on `decisions.jsonl` (incl. human overrides = free labels) and regenerates `abuseTree.ts` —
  the agent's code never changes. That's the model-improvement loop, closed.
- **Auditable:** every decision, auto or escalated, lands in `decisions.jsonl`.

## Architecture

```
You (claim) ─► sub CLI (ReAct loop, JSON-forced) ─► Subconscious tim-qwen3.6-27b
                       │  calls in-process MCP tools (src/tools/refund.ts):
                       ├─ get_order              (carrier status, signature, size)
                       ├─ get_customer_history   (refund history, tenure, LTV)
                       ├─ verify_image           (AI/manipulation forensics — mocked)
                       ├─ assess_refund_risk      (scorecard + learned tree)
                       ├─ get_resolution_options  (FinOps: cost of each option)
                       └─ record_decision        (append decisions.jsonl)
```
