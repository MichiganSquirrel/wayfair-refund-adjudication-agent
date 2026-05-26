# 60-Second Demo Video — Script, Storyboard & Recording Guide

**Format:** screen-recording of the live agent (the terminal is the star) + voiceover (or captions) + 2 title cards.
**Show 2 scenarios live:** (1) FinOps auto-resolve, (4) AI-fake photo → escalate. Mention the rest verbally.

---

## A. The 60-second voiceover script (English, ~130 words)

> Read at a calm demo pace (~140 wpm). Word counts per segment keep you on time.

**[0:00–0:04] — TITLE CARD 1 + VO** *(13 words)*
> "Wayfair handles twenty-two million customers a year — and every refund is a costly decision."

**[0:04–0:10] — over terminal opening / banner** *(20 words)*
> "Most systems ask 'how much do we refund?' Ours asks a better one: what's fair to the customer and cheapest for Wayfair?"

**[0:10–0:30] — SCENARIO 1 live (FinOps win)** *(42 words)*
> "A floor lamp arrived cracked. The agent checks the order, verifies the photo is real, scores abuse risk — low. Then the FinOps move: returning this oversized lamp costs eighty-five dollars. So it grants a twenty-four-dollar partial refund and lets the customer keep it."

**[0:30–0:45] — SCENARIO 4 live (catches fraud → escalate)** *(34 words)*
> "Next, a damaged-sofa claim with a photo — but forensics flag it eighty-eight-percent AI-generated. The agent won't auto-pay; it escalates. Only the hard cases — fake evidence, delivery conflicts, abuse patterns — reach a human."

**[0:45–0:60] — CLOSE + TITLE CARD 2** *(24 words)*
> "Every decision is logged, so data science retrains the model — the agent's code never changes. Fair, low-cost, and smarter every day."

*Total ≈ 133 words ≈ 57s spoken, leaving ~3s of breathing room. If you run long, cut the first sentence of 0:04–0:10.*

---

## B. Caption-only variant (if you DON'T record voice)

Put these as big bottom-center captions, synced to the cuts. Punchier, fewer words:

- **0:00** `Wayfair: 22M customers/year. Every refund is a costly decision.`
- **0:05** `Wrong question: "how much to refund?"  →  Right: "fair to the customer, cheapest for Wayfair?"`
- **0:10** `Cracked lamp · photo verified · low risk`
- **0:18** `Return = $85 freight  ✕`
- **0:22** `Keep it + $24 partial refund  ✓  cheaper + easier`
- **0:30** `Damaged-sofa photo… 88% AI-GENERATED 🚩`
- **0:37** `Won't auto-pay → escalate to human`
- **0:42** `Only hard cases reach a person: fake evidence · delivery conflicts · abuse`
- **0:48** `Every decision logged → DS retrains the model → agent code unchanged`
- **0:54** `Fair. Low-cost. Smarter every day.`

---

## C. Shot-by-shot storyboard

| Time | Screen | Action / what to capture |
|---|---|---|
| 0:00–0:04 | **Title card 1** | "Refund Adjudication Agent — Customer Service × FinOps" |
| 0:04–0:10 | Terminal | `npm run dev` already open; the colored banner (model · tools) visible |
| 0:10–0:14 | Terminal | Paste **claim 1**; show the `→` tool calls scrolling (order, customer, verify_image) |
| 0:14–0:20 | Terminal — **HOLD/ZOOM** | Zoom the `assess_refund_risk` result: `risk_band: LOW` |
| 0:20–0:27 | Terminal — **HOLD/ZOOM** | Zoom the resolution-options table: `partial_refund_keep $24` ◀ vs `return_refund $146.39` |
| 0:27–0:30 | Terminal — **HOLD** | The green `✅ DECISION` line (the $24 keep-it answer) |
| 0:30–0:34 | Terminal | Paste **claim 2**; show `→ verify_image` |
| 0:34–0:40 | Terminal — **HOLD/ZOOM** | Zoom the verdict: `SUSPECT — likely AI-generated`, `ai_generated_likelihood 0.88` |
| 0:40–0:45 | Terminal — **HOLD** | The `✅ DECISION` line: *Escalated to human* |
| 0:45–0:52 | Terminal (optional) | `cat decisions.jsonl` — the audit log scrolling = "everything is logged" |
| 0:52–0:60 | **Title card 2** | Closing line + "Built on Subconscious · MCP" |

> Editing tip: a real run is ~6s. Record it, then in iMovie **trim the dead gaps** and **freeze-frame ~2s on each "money" result** (LOW risk, the $24-vs-$146 table, the 88% AI flag, each ✅). The zoom-and-hold is what makes 60s readable.

---

## D. The two on-screen commands

Pre-flight (once, so the log is clean and the model is warm):
```bash
cd ~/wayfair-refund-agent/hack-cli-starter
rm -f decisions.jsonl
npm run build && npm link        # so `sub` works; or just use `npm run dev`
sub adjudicate "warmup C1002 ORD-5540" >/dev/null 2>&1   # pre-warm (ignore output)
```

Then record. **Recommended: the pretty REPL** (`npm run dev`), paste each claim at the `›` prompt:

**Claim 1 (FinOps win):**
```
Adjudicate a refund: customer C1003, order ORD-5582 — the floor lamp arrived with a cracked base, photo evidence photo_lamp_01.
```
**Claim 2 (AI fake → escalate):**
```
Adjudicate: customer C1006, order ORD-5630 — the sofa cover arrived damaged, photo evidence photo_sofa_ai.
```

*(Alternative for a cleaner, scriptable trace: `sub adjudicate "<claim>"` headless — but the REPL's colors + banner film better.)*

---

## E. Title-card text (drop into Keynote / Canva / Google Slides)

**Card 1 (open):**
```
Refund Adjudication Agent
Customer Service  ×  FinOps
Wayfair Hackathon
```
**Card 2 (close):**
```
Fair to the customer.  Lowest cost to Wayfair.
Conflicts · fake photos · abuse  →  humans only.
Every decision logged → the model retrains itself.
Built on Subconscious + MCP
```

---

## F. Recording recipe (all Mac-native, free)

1. **Make the terminal film-ready:** big font (⌘ +, aim ~18–22pt), wide window, a clean/dark theme, `clear` before each run. Hide any clutter in your prompt.
2. **Screen-record:** ⌘⇧5 → "Record Selected Portion" → frame just the terminal → Record. (Or QuickTime → File → New Screen Recording.)
3. **Do the two claims** with a beat between them. Let each `✅ DECISION` sit on screen ~2s.
4. **Voiceover:** record narration in QuickTime (File → New Audio Recording) reading section A, or add it directly on the iMovie timeline. No voice? Use the section B captions instead (big, bottom-center).
5. **Edit in iMovie (or CapCut):** title card 1 → terminal clips (trim dead air, freeze-frame the money shots per the storyboard) → title card 2. Optional soft royalty-free music under the VO.
6. **Export:** 1080p, MP4, ≤ 60s. Done.

---

## G. 30-second fallback (if the deadline is tight)

Cut scenario 4 and the audit-log beat. Keep: title card (3s) → scenario 1 FinOps win (22s) → one-line close (5s). The $24-vs-$146 keep-it moment alone tells the whole FinOps story.
