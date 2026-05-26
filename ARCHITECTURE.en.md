# Wayfair Refund Adjudication Agent — Architecture (English)

> An autonomous agent that, for every refund claim, reaches the resolution that is **fair to the customer and lowest-cost to Wayfair** — or **escalates to a human** when the rules require it — and logs every decision so the Data Science team can keep improving the model.
> Built on Subconscious `tim-qwen3.6-27b` (OpenAI-compatible) + a client-side ReAct loop + in-process MCP tools.

---

## Table of contents

1. [Overview & the business thesis](#1-overview--the-business-thesis)
2. [Core architecture (read this first)](#2-core-architecture-read-this-first)
3. [System diagram](#3-system-diagram)
4. [Lifecycle of one adjudication](#4-lifecycle-of-one-adjudication)
5. [Folder & file breakdown](#5-folder--file-breakdown)
6. [Business logic in detail](#6-business-logic-in-detail)
7. [The six demo scenarios](#7-the-six-demo-scenarios)
8. [How to run the demo](#8-how-to-run-the-demo)
9. [Extension points](#9-extension-points)
10. [Production hardening checklist](#10-production-hardening-checklist)
11. [Tech stack](#11-tech-stack)

---

## 1. Overview & the business thesis

Wayfair serves ~22M customers and ~$12B revenue a year. Refunds/returns sit at the intersection of Customer Service and Financial Operations (FinOps). This project automates **refund adjudication** with an agent.

**The thesis: don't ask "how much should we refund" — ask "which resolution keeps the customer whole at the lowest cost to the company."**

Wayfair sells bulky home goods, so **shipping an item back often costs more than the item itself**. "Keep the item + partial refund" or "store credit" frequently beats "full refund + return" on cost *and* on customer experience. That's the win that satisfies both FinOps and Customer Service.

Three pillars make the full story:

| Pillar | How |
|---|---|
| **Save money (FinOps)** | Price every resolution by expected cost to Wayfair; recommend the cheapest policy-allowed, customer-fair option. |
| **Risk + human-in-the-loop** | Four escalation triggers — data conflict, suspect evidence (AI photo), abuse pattern, amount over cap — so humans only see what needs them. |
| **Explainable + self-improving** | A transparent scorecard gives every decision a "why"; a decision tree gives a probability; every decision (incl. human overrides) is logged, and the DS team retrains by regenerating a single file — the agent code never changes. |

---

## 2. Core architecture (read this first)

The whole design follows from one Subconscious constraint:

> **Subconscious exposes an OpenAI-compatible endpoint (`https://api.subconscious.dev/v1`, model `subconscious/tim-qwen3.6-27b`), but it does NOT accept a `tools` field — there is no server-side function-calling.**

So tool-calling happens **client-side**. That yields a clean split:

```
┌─────────────────────────────────────────────────────────────┐
│  BRAIN (reasoning)  =  Subconscious TIM model                 │
│  — decides which tool to call next, and when to finalize      │
└───────────────────────────┬─────────────────────────────────┘
                            │ OpenAI Chat Completions protocol
                            │ response_format = forced JSON
                            ▼
┌─────────────────────────────────────────────────────────────┐
│  ReAct loop (src/agent/loop.ts) — we run it on the CLIENT     │
│  Reason (ask model) → Act (run tool) → Observe (feed back)    │
└───────────────────────────┬─────────────────────────────────┘
                            │ MCP protocol (stdio)
                            ▼
┌─────────────────────────────────────────────────────────────┐
│  TOOLS (backend) = in-process MCP server (src/tools/refund.ts)│
│  6 tools = order / customer / evidence / risk / cost / log    │
└─────────────────────────────────────────────────────────────┘
```

Key points:

- **The model only emits structured JSON.** Each turn is either `{"action":"tool_call","tool":...,"arguments":...}` or `{"action":"final_answer","content":...}`, enforced by `response_format: json_schema`. The loop never has to guess (see `RESPONSE_FORMAT` in `src/agent/loop.ts`).
- **Tools are in-process MCP servers.** No public URL, no tunnel, no deploy. At startup the CLI spawns each tool file as a stdio subprocess (`npx tsx` / `node`); the CLI itself is the MCP client.
- **Adding a tool = write a file + register one line.** The agent's behavior (its SOP) lives in one string in `src/prompt.ts`.

> A small, explicit loop you control beats a black box you can't. The day Subconscious ships native tool-calling, you'd rewrite only `src/agent/loop.ts` — nothing else moves.

---

## 3. System diagram

```
                      You (enter a refund claim)
                              │
        ┌─────────────────────▼──────────────────────┐
        │  sub CLI  (src/index.tsx, commander)         │
        │   ├─ sub                → interactive REPL    │
        │   ├─ sub adjudicate "…" → one-shot headless ⭐ │
        │   ├─ sub config / init  → config & first-run  │
        └─────────────────────┬──────────────────────┘
                              │
        ┌─────────────────────▼──────────────────────┐
        │  ReAct loop  src/agent/loop.ts               │
        │  ─ build system prompt (SOP + tool list)      │
        │  ─ loop: ask model → parse JSON → run tool →  │
        │          feed result back                     │
        │  ─ maxSteps=12 guards infinite loops          │
        └──────┬───────────────────────────┬──────────┘
               │ OpenAI protocol            │ MCP / stdio
               ▼                           ▼
   ┌───────────────────────┐   ┌──────────────────────────────────┐
   │ Subconscious TIM model │   │ McpManager  src/mcp/client.ts      │
   │ tim-qwen3.6-27b        │   │  connects + flattens to refund__*  │
   │ (src/lib/client.ts)    │   └───────────────┬──────────────────┘
   └───────────────────────┘                   │ spawns stdio subprocs
                                               ▼
                        ┌───────────────────────────────────────────┐
                        │  Refund toolset  src/tools/refund.ts (6)    │
                        │  ┌─────────────────────────────────────┐  │
                        │  │ get_order             order / carrier  │  │
                        │  │ get_customer_history  customer history │  │
                        │  │ verify_image          evidence (mock)  │  │
                        │  │ assess_refund_risk    scorecard + tree │  │
                        │  │ get_resolution_options FinOps costing  │  │
                        │  │ record_decision       audit log        │  │
                        │  └─────────────────────────────────────┘  │
                        └───────────┬───────────────────┬───────────┘
                                    │                   │
              ┌─────────────────────▼──┐   ┌────────────▼─────────────────┐
              │ data src/tools/         │   │ model src/tools/              │
              │  refundData.ts          │   │  abuseModel.ts (scorecard+fuse)│
              │  (customers/orders/...) │   │  abuseTree.ts  (trained tree)⭐│
              └─────────────────────────┘   └──────────────▲───────────────┘
                                                          │ generates
                                            train_abuse_model.py (pure Python)
                                                          ▲
                                                          │ retrains from
                                              decisions.jsonl (audit log, incl. overrides)
```

---

## 4. Lifecycle of one adjudication

Using **Scenario 1 (damaged lamp, auto-resolved)**, mapped to code:

| Step | What happens | Code |
|---|---|---|
| 0 | You run `sub adjudicate "customer C1003, order ORD-5582, lamp cracked, evidence photo_lamp_01"` | `src/commands/adjudicate.ts` |
| 1 | Load config, resolve API key, create the OpenAI client (pointed at Subconscious) | `lib/config.ts` → `lib/client.ts` |
| 2 | Start `McpManager`, spawn tool subprocesses (`refund.ts` …), flatten tools to `refund__get_order` etc. | `mcp/client.ts` `connectAll` |
| 3 | Build the system prompt: **SOP (PERSONA) + each tool's name/description/JSON schema** | `prompt.ts` `buildSystemPrompt` |
| 4 | Enter the ReAct loop. Turn 1: model reads the SOP, emits `{"action":"tool_call","tool":"refund__get_order",...}` | `agent/loop.ts` |
| 5 | The loop runs that tool → returns the order JSON (carrier=delivered, oversized, $59.99) → fed back as the next user message | `mcp/client.ts` `callTool` |
| 6 | Model follows the SOP: `get_customer_history` (good) → `verify_image` (AUTHENTIC) → `assess_refund_risk` (LOW) → `get_resolution_options` (recommends keep+refund $24) | tools in `refund.ts` |
| 7 | Model calls `record_decision` (auto_resolved, $24, with cost rationale) → appends a line to `decisions.jsonl` | `refund.ts` `record_decision` |
| 8 | Model emits `{"action":"final_answer","content":"...$24 refund, keep the lamp..."}`; loop ends | `agent/loop.ts` |
| 9 | The headless command prints `→ tool / ← result / ✅ decision` to the terminal | `adjudicate.ts` `onEvent` |

> Each turn the model may call exactly one tool, sees the result, then decides the next step — that's ReAct (Reason→Act→Observe). A full run is typically 5–6 tool calls, ~6 seconds.

---

## 5. Folder & file breakdown

Legend: ⭐ = added/generated by this project; ◦ = starter scaffold (understand it, rarely touch it).

```
hack-cli-starter/
├── src/
│   ├── index.tsx              ◦ CLI entry: commander registers all subcommands; bare `sub` = default chat
│   ├── prompt.ts              ⭐ PERSONA = the adjudication SOP (agent's rules) + buildSystemPrompt (renders tools into the system message)
│   │
│   ├── agent/
│   │   └── loop.ts            ◦ ★HEART★ the ReAct loop; response_format-forced JSON; maxSteps=12; emits AgentEvent
│   │
│   ├── lib/
│   │   ├── client.ts          ◦ creates the OpenAI client pointed at Subconscious base_url
│   │   ├── config.ts          ◦ config schema (apiKey/baseUrl/model/enableThinking); reads .env; conf store; resolveApiKey
│   │   └── servers.ts         ◦ McpServer type + bundledToolServer (local stdio tool) + serverFromUrl (remote MCP)
│   │
│   ├── mcp/
│   │   └── client.ts          ◦ McpManager: connectAll/connect/getTools/callTool/close; flattens tools to <server>__<tool>
│   │
│   ├── commands/
│   │   ├── index.ts           ⭐(edited) command registry; added registerAdjudicate
│   │   ├── chat.tsx           ◦ default `chat`: wires client+mcp, renders the Ink REPL
│   │   ├── adjudicate.ts      ⭐ `sub adjudicate "<claim>"`: one-shot headless adjudication, prints tool trace + decision
│   │   ├── config.ts          ◦ `sub config`: view/set configuration
│   │   ├── init.ts            ◦ `sub init`: first-run setup, store API key
│   │   └── _template.ts       ◦ template for a new command
│   │
│   ├── components/
│   │   ├── Chat.tsx           ◦ Ink REPL UI: renders AgentEvents as colored entries (→tool yellow / ←result dim / sub magenta / errors red); /clear; Ctrl-C; history
│   │   └── Banner.tsx         ◦ startup banner (model / tool count / server count)
│   │
│   ├── slashCommands/
│   │   ├── index.ts           ◦ slash-command registry + dispatcher
│   │   ├── help.ts            ◦ /help
│   │   ├── tools.ts           ◦ /tools — list connected tools
│   │   ├── clear.ts           ◦ /clear — reset context
│   │   ├── exit.ts            ◦ /exit
│   │   ├── types.ts           ◦ SlashCommand / SlashContext types
│   │   └── _template.ts       ◦ template for a new slash command
│   │
│   └── tools/
│       ├── index.ts           ⭐(edited) tool registry: filesystem (kept, unused) + refund ⭐
│       ├── refund.ts          ⭐ ★HEART★ refund toolset: one MCP server hosting 6 tools
│       ├── refundData.ts      ⭐ mock backend: customers/orders/evidence/policy/return-shipping/partial-rates (+ types)
│       ├── abuseModel.ts      ⭐ abuse risk: scorecard (explainable) + tree walk + fusion
│       ├── abuseTree.ts       ⭐(generated) the trained decision tree + metadata (do not hand-edit)
│       ├── filesystem.ts      ◦ built-in example tool (kept, but the SOP never uses it)
│       └── weather.ts         ◦ built-in example tool (removed from the registry; kept for reference)
│
├── train_abuse_model.py       ⭐ pure Python (zero deps) trains a depth-3 CART → generates abuseTree.ts
├── run-demo.sh                ⭐ run all 6 scenarios + print the audit log
├── mcptest.mjs                ⭐ offline test of the MCP tool layer (real subprocess, no API key)
├── selftest.mjs               ⭐ offline test of the business logic (risk + FinOps numbers, no API key)
├── decisions.jsonl            ⭐(runtime) the audit log, one decision per line
├── DEMO.md                    ⭐ demo script: the 6 claim texts + the 60-second pitch
├── ARCHITECTURE.en.md         ⭐ this file
├── ARCHITECTURE.zh.md         ⭐ Chinese version
│
├── package.json               ◦ deps & scripts (build/dev/start/typecheck)
├── tsconfig.json              ◦ TS config: NodeNext + ESM + strict (relative imports must carry .js)
├── .env / .env.example        ◦ SUBCONSCIOUS_API_KEY lives here (.env is gitignored)
├── README.md                  ◦ the starter's own readme
└── dist/                      ◦(generated) tsc output; this is what `sub`/headless actually runs
```

### You really only need to understand/touch 5 files

| File | Role | Typical change |
|---|---|---|
| `src/prompt.ts` | the agent's adjudication SOP | tweak steps, escalation rules, tone |
| `src/tools/refund.ts` | the 6 tool implementations | add/modify tool logic |
| `src/tools/refundData.ts` | mock data + policy + cost params | change policy, return shipping, partial rates, add customers/orders |
| `src/tools/abuseModel.ts` | scorecard + tree fusion | tune scorecard weights/thresholds |
| `train_abuse_model.py` | trains the decision tree | change features/labeling, retrain |

---

## 6. Business logic in detail

### 6.1 The adjudication SOP (in `src/prompt.ts` PERSONA)

The agent runs these **in order** for every claim, stopping the moment an escalation trigger fires:

```
1. get_order(order_id) + get_customer_history(customer_id)
   Note carrier_status and signature_on_delivery.

2. [CONFLICT CHECK] Customer says "never arrived" but carrier = delivered (esp. with signature)
   → data conflict → do NOT auto-resolve → escalate (record outcome=escalated_to_human) → stop.

3. [EVIDENCE CHECK] Claim references a photo (evidence ref) → verify_image
   → if SUSPECT (likely AI-generated/manipulated) → escalate → stop.

4. [RISK CHECK] assess_refund_risk(customer_id)
   → if risk_band=HIGH or recommend_escalate=true → escalate → stop.

5. [RESOLVE] get_resolution_options(order_id, condition)
   → if exceeds_auto_approve_cap=true → escalate;
   → else choose the recommended (cheapest + policy-allowed + customer-fair) option.

6. record_decision(...)  ← BOTH auto-resolutions and escalations must record before the final answer.
```

Hard rules: both escalations and auto-resolutions **must** call `record_decision`; never approve the same `order_id` twice (idempotent); the final answer states the decision, the amount, and a one-line reason a customer would accept (for escalations, the trigger + what the human should check).

### 6.2 The six tools (`src/tools/refund.ts`)

| Tool | Input | Returns | Notes |
|---|---|---|---|
| `get_order` | `order_id` | item, price, size class, carrier status, signature | source of truth for conflict detection |
| `get_customer_history` | `customer_id` | tenure, lifetime orders/value, refund counts & rate, "never arrived" claims, abuse flags | source of risk features |
| `verify_image` | `evidence_ref` | exif, AI-likelihood, manipulation score, verdict, escalate | **mock**; prod = C2PA + a real detector |
| `assess_refund_risk` | `customer_id` | risk_band, recommend_escalate, scorecard{score,reasons}, model{prob,path,meta} | scorecard + tree fusion |
| `get_resolution_options` | `order_id`, `condition` | cost of each policy-allowed resolution, cap, over-cap flag, recommended, policy note | **FinOps core** |
| `record_decision` | `order_id,customer_id,outcome,resolution?,refund_amount_usd?,rationale` | write confirmation | appends a line to `decisions.jsonl` |

Each tool is a standard MCP `registerTool` (name + description + Zod input schema + handler). All return `{content:[{type:"text",text: JSON}]}`. **Note: never `console.log` in a tool file** (stdin/stdout is the MCP channel); use `console.error` to debug.

### 6.3 The abuse risk model (`src/tools/abuseModel.ts`)

Two scorers coexist, on purpose:

**(a) Scorecard `scorecard()`** — hand-written weighted rules; fully transparent, audit-friendly, always yields a human-readable "why":

| Signal | Points |
|---|---|
| refunds in last 30 days ≥ 2 | `+min(40, (n−1)×20)` |
| refund rate ≥ 50% | +35 (≥30% → +20) |
| prior "never arrived" claims ≥ 2 | `+min(45, n×18)` |
| account age < 60 days | +15 |
| lifetime value ≥ $1500 | −10 (trusted customer) |

Bands: `≥60 HIGH / ≥30 MEDIUM / else LOW`.

**(b) Decision tree `treeProbability()`** — the depth-3 CART in `abuseTree.ts` (trained in Python, imported as data). It records the decision path as it walks (auditable). The rules actually learned:

```
if delivered_not_received_claims <= 0.5:
    if refund_rate <= 0.9:
        if refund_count_30d <= 0.5  → abuse prob 0.106  (n=432)
        else                        → 0.395            (n=81)
    else (refund_rate > 0.9)        → 0.811            (n=37)
else (has prior "never arrived"):
    if refund_rate <= 0.103         → 0.444            (n=90)
    else:
        if lifetime_value <= 1502   → 0.900            (n=40)   ← low value + prior claim = highly suspect
        else                        → 0.550            (n=20)   ← high-value customer protected
```

Metadata: 700 synthetic rows, train accuracy 0.803, base abuse rate 0.279; feature importance `refund_rate 0.437 / never_arrived_claims 0.396 / refund_count_30d 0.130 / lifetime_value 0.037 / account_age 0`.

**(c) Fusion `assessRisk()`** — `risk_band = max(scorecard band, tree band)` (the stricter of the two); `recommend_escalate = (risk_band==HIGH)`. Tree bands: `p≥0.6 HIGH / ≥0.3 MEDIUM / else LOW`.

> **The feature schema is a three-way contract**: `train_abuse_model.py`, the customer fields in `refundData.ts`, and the scorecard in `abuseModel.ts` must all use the same feature names: `refund_count_30d, refund_rate, account_age_days, delivered_not_received_claims, lifetime_value`.

### 6.4 The FinOps cost model (`priceResolutions` in `src/tools/refund.ts`)

Let `P` = price paid, `C` = COGS, `S` = return shipping by size (parcel $9 / oversized $85 / freight $180). **"Cost to Wayfair" = cash out + value lost − value recovered**:

| Resolution | Cost formula | Intuition |
|---|---|---|
| `full_refund` | `P` | refund in full, customer keeps item (not worth hauling a damaged item back) |
| `partial_refund_keep` | `P × partial_rate` | keep item, no return logistics. Rates: damaged/defective 0.4, not_as_described 0.3, changed_mind 0.25 |
| `return_refund` | `P + S + 8 − C×0.3` | refund + return ship + $8 inspection − salvage; **often the most expensive for bulky items** |
| `replacement` | `C + S` | reship: COGS + outbound shipping |
| `store_credit` | `P × 0.82` | credit is cheaper than cash (retained margin / breakage) |

`get_resolution_options` only prices the **policy-allowed set**, sorts ascending by cost, and `recommended` is the cheapest; if `P > auto_approve_cap` it sets `exceeds_auto_approve_cap=true` and the SOP escalates.

> **Hero example (damaged lamp $59.99 oversized):** keep+refund `$24` ◀ recommended ｜ store credit `$49.19` ｜ full refund `$59.99` ｜ replacement `$107` ｜ return+refund `$146.39`. Keep-item is **6× cheaper** than a return.

### 6.5 The policy engine (`POLICY` in `src/tools/refundData.ts`)

Configured per claim reason (condition): allowed resolution set, auto-approve cap, whether the customer pays return shipping, and a note.

| condition | allowed resolutions | cap | note |
|---|---|---|---|
| `damaged_on_arrival` | full / partial+keep / return / replacement / credit | $200 | photo evidence required |
| `defective` | same | $200 | prefer replacement |
| `not_as_described` | return / partial+keep / credit | $150 | verify listing vs. item |
| `changed_mind` | return / credit | $100 | customer pays return shipping |
| `never_arrived` | full / replacement | $200 | **if carrier=delivered → escalate (conflict / porch theft)** |

### 6.6 The data model (`src/tools/refundData.ts`)

- **Customer**: id, name, account age, lifetime orders/value, 30d/365d refund counts, refund rate, "never arrived" claims, abuse flags. (6: C1001–C1006)
- **Order**: id, customer, item (sku/name/category/price/COGS/size class), order date, carrier status, delivery date, signature. (6: ORD-5582/5540/5611/5630/5655/5700)
- **Evidence**: ref, EXIF present, AI-likelihood, manipulation score, notes. (4, incl. one "AI fake" `photo_sofa_ai`)
- **POLICY / RETURN_SHIPPING / PARTIAL_RATE**: policy table, return-shipping table, partial-refund-rate table.

### 6.7 Audit & feedback loop

`record_decision` appends every decision (inputs, resolution, amount, rationale, timestamp) to `decisions.jsonl`. This closes the "self-improving model" loop:

```
agent decisions + human overrides  ──write──▶  decisions.jsonl  ──as labelled data──▶
   train_abuse_model.py retrains  ──generates──▶  abuseTree.ts  ──▶  agent uses the new model (no code change)
```

Human overrides are especially valuable: they are *free labels* that correct exactly where the model was wrong.

---

## 7. The six demo scenarios

| # | Claim | Customer/Order | Agent path | Outcome |
|---|---|---|---|---|
| 1 | damaged lamp | C1003 / ORD-5582 | order→customer→verify✓→risk LOW→options | **auto: keep+refund $24** (saves $36 vs full; avoids $85 return) |
| 2 | lost wall clock | C1002 / ORD-5540 | order(lost)→customer→risk→options (skips verify — no photo) | **auto: replacement $18** (< $28 full refund) |
| 3 | rug "never arrived" | C1004 / ORD-5611 | order(signed!)→customer→**escalate immediately** | **escalate: data conflict** |
| 4 | sofa cover AI photo | C1006 / ORD-5630 | order→customer→verify(SUSPECT 0.88)→**escalate** | **escalate: suspect evidence** |
| 5 | nightstand defect (repeat abuser) | C1005 / ORD-5655 | order→customer→verify✓**real photo**→risk HIGH(135)→**escalate** | **escalate: abuse pattern** (photo real but pattern suspect) |
| 6 | $1299 sofa (great customer) | C1001 / ORD-5700 | order→customer→verify✓→risk LOW→options(over cap)→**escalate** | **escalate: over $200 cap** (still pre-computes $519.6 recommendation for the human) |

Three emergent behaviors worth narrating: **Scenario 2** — the agent skips verify_image on its own (no photo) = reasoning, not a rigid script; **Scenario 5** — a real photo still escalates because of the abuse pattern = defense in depth; **Scenario 6** — even when escalating, it pre-computes the cheapest fair option for the human = the agent does the FinOps legwork.

---

## 8. How to run the demo

### 8.0 Prerequisites

- Node ≥ 20, Python 3 (only for retraining the model; zero third-party deps).
- A Subconscious API key: <https://www.subconscious.dev/platform>

### 8.1 Install + configure key + build

```bash
cd ~/wayfair-refund-agent/hack-cli-starter

# Install deps (if ~/.npm cache throws a permission error, use a temp cache dir)
npm install --cache /tmp/wf-npm-cache

# Drop in the API key (.env is auto-read and gitignored)
printf 'SUBCONSCIOUS_API_KEY=sk-your-key\n' > .env

# Build
npm run build
```

### 8.2 Run the demo (four ways, pick one)

```bash
# A) All 6 scenarios + audit log (best for the stage, ~34s)
bash run-demo.sh

# B) A single scenario, headless (clean trace, repeatable, screenshot-able)
node dist/index.js adjudicate "Adjudicate a refund: customer C1003, order ORD-5582. The customer says their floor lamp arrived with a cracked base and uploaded a photo, evidence ref photo_lamp_01."

# C) Interactive REPL (most "conversational"; paste a claim live)
npm run dev            # dev mode, no build needed
# or: npm run build && npm link && sub

# D) Inspect the audit log
cat decisions.jsonl
```

> `DEMO.md` has all 6 claim texts + the 60-second pitch. `sub adjudicate --thinking "<claim>"` enables extended thinking (a fallback if the model ever skips a step).

### 8.3 Retrain the decision tree (optional; demo the "self-improving" story)

```bash
python3 train_abuse_model.py     # regenerates src/tools/abuseTree.ts and prints the learned rules
npm run build                    # make the new model take effect
```

### 8.4 Key-free offline self-checks (validate logic / tool layer)

```bash
node selftest.mjs    # risk scores + FinOps numbers (pure logic)
node mcptest.mjs     # really spawns refund.js and calls each tool over MCP
```

### 8.5 Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `Cannot find type definition file for 'node'` | dev deps not installed. `npm install --include=dev --cache /tmp/wf-npm-cache` |
| `npm ERR! EACCES ... _cacache` | `~/.npm` cache perms are broken. Add `--cache /tmp/wf-npm-cache` |
| `No Subconscious API key found` | no key. Write `.env` or `export SUBCONSCIOUS_API_KEY=...` |
| agent skips steps / ignores SOP | add `--thinking` to `adjudicate`/`chat`; or tighten the SOP wording in `src/prompt.ts` |
| tool errors about stdio | never `console.log` in a tool file; use `console.error` |

---

## 9. Extension points

| Goal | How |
|---|---|
| **Add a tool** | add a `server.registerTool(...)` block in `src/tools/refund.ts`; mention it in the SOP if needed |
| **Add a separate tool server** | copy `weather.ts` → new file → add `bundledToolServer("name","file")` to `src/tools/index.ts` |
| **Use a remote MCP tool** | add `serverFromUrl("https://.../mcp", "name", "token")` in `src/tools/index.ts` |
| **Change the flow/tone** | edit the PERSONA in `src/prompt.ts` |
| **Change policy / return shipping / partial rates** | edit `POLICY` / `RETURN_SHIPPING` / `PARTIAL_RATE` in `src/tools/refundData.ts` |
| **Tune risk thresholds** | edit the scorecard weights & band cutoffs in `src/tools/abuseModel.ts` |
| **Swap / retrain the model** | change features or labeling in `train_abuse_model.py` → retrain → rebuild |
| **Add a CLI / slash command** | copy `commands/_template.ts` or `slashCommands/_template.ts` + register one line |
| **Change model / enable thinking** | `sub config set model ...` / `sub config set enableThinking true`, or `--model/--thinking` at runtime |

---

## 10. Production hardening checklist

This is a hackathon MVP. Before production, replace/harden:

- **Image forensics**: `verify_image` is a lookup mock. Use C2PA provenance + a real AI/manipulation detector.
- **Data access**: `refundData.ts` is in-memory mock. Swap for real APIs — Orders service, CRM, policy engine, inventory/logistics pricing (MCP tools can issue HTTP directly).
- **Policy engine**: currently a static table. Integrate a rules/compliance system with versioning and approvals.
- **Idempotency & concurrency**: `record_decision` appends to a file. Use transactional storage + dedupe by `order_id` to prevent double refunds.
- **Audit & privacy**: route `decisions.jsonl` into a compliant retention store; redact PII.
- **Observability**: instrument tool calls (latency, success rate); add SLAs on escalations.
- **AuthZ & money guardrails**: the $200/category cap is the first guardrail; add tiered authorization + dual review for large amounts.
- **Human handoff**: escalations currently just log. Integrate a ticketing system and push a structured handoff packet to agents.
- **Regression tests**: `selftest.mjs`/`mcptest.mjs` are seeds; add a golden-case suite in CI.

---

## 11. Tech stack

| Layer | Technology |
|---|---|
| Model | Subconscious **TIM** (Thread Inference Model) `tim-qwen3.6-27b`, OpenAI-compatible endpoint |
| Agent loop | custom client-side ReAct (`agent/loop.ts`), constrained by `response_format: json_schema` |
| Tool protocol | **MCP** (Model Context Protocol), stdio transport, in-process subprocesses |
| CLI / TUI | `commander` + `ink` + `ink-text-input` + `ink-spinner` (React-rendered terminal) |
| Model client | official `openai` SDK (pointed at the Subconscious base_url) |
| Validation / config | `zod` + `conf` |
| Tree training | pure Python 3 stdlib (hand-written depth-3 CART, zero third-party deps) |
| Language / build | TypeScript (NodeNext + ESM + strict), compiled by `tsc`, run in dev via `tsx` |

---

*This document reflects the current code. If you change the code, update this file and `ARCHITECTURE.zh.md` to match.*
