# Presentation Speech — Refund Adjudication Agent

Deck: `deck.html` (open in browser → fullscreen to present, or ⌘P → Save as PDF).
~3.5 minutes, 8 slides. **English = what you say. 中文 = 理解/排练用(也可直接用中文讲).**
💡 Tip: on slides 6–7 you can switch to the live terminal (`npm run dev`) instead of the static slide.

---

## Slide 1 — Title  *(~15s)*

**EN:** "Hi, we built the **Refund Adjudication Agent**. Wayfair handles refunds for 22 million customers a year — so we asked: can an agent decide each one fairly for the customer, and at the lowest cost for Wayfair? Here's how it works."

**中文:** "大家好,我们做的是**退款裁决 Agent**。Wayfair 每年要为 2200 万客户处理退款——我们想:能不能让一个 agent 对每一笔退款,既对客户公平、又对公司成本最低地做出裁决?下面看它怎么工作。"

---

## Slide 2 — Problem & thesis  *(~25s)*

**EN:** "Most refund systems ask one question: *how much do we refund?* We think that's the wrong question. The right one is: *what's fair to the customer **and** cheapest for Wayfair?* And here's the key insight — Wayfair sells bulky furniture, so **shipping an item back often costs more than the item itself.** That means sometimes the best answer is: let the customer keep it and give a partial refund. That's the FinOps angle we built around."

**中文:** "大多数退款系统只问一个问题:*该退多少钱?* 我们认为这是错的问题。对的问题是:*怎样既对客户公平、又对公司最省?* 关键洞察是——Wayfair 卖的是大件家具,**把商品退回来的运费常常比商品本身还贵。** 所以有时最优解是:让客户留着货、退一部分钱。这就是我们整个设计的 FinOps 出发点。"

---

## Slide 3 — Architecture  *(~30s)*

**EN:** "The architecture is four layers. The **brain** is a Subconscious TIM model — it decides what to do next. It drives a **ReAct loop** that we run ourselves on the client: the model replies in strict JSON — either 'call a tool' or 'final answer.' The tools are **six in-process MCP tools** — no network, no servers to deploy. And behind them sits the **data and the models** — orders, customers, policy, plus our risk scorecard and decision tree. Subconscious deliberately has no server-side tool-calling, so we own the loop — a small, explicit loop beats a black box."

**中文:** "架构分四层。**大脑**是 Subconscious 的 TIM 模型,负责决定下一步做什么;它驱动一个我们自己在客户端跑的 **ReAct 循环**——模型只用严格 JSON 回复:要么'调工具',要么'给最终答案'。工具是**六个进程内的 MCP 工具**,不走网络、不用部署服务器。再往后是**数据和模型**——订单、客户、政策,加上我们的风险评分卡和决策树。Subconscious 故意不做服务端工具调用,所以循环掌握在我们手里——一个小而透明、自己可控的循环,胜过一个黑盒。"

---

## Slide 4 — How a decision is made  *(~30s)*

**EN:** "For every claim the agent runs the same procedure. One: read the order and the customer. Two: check for a **conflict** — if the carrier says delivered-and-signed but the customer says it never arrived, stop and escalate. Three: if there's a **photo**, verify it — if it looks AI-generated or edited, escalate. Four: score **abuse risk** — if it's high, escalate. Five: otherwise **resolve** — price the options and pick the cheapest fair one, unless the amount is over the cap. Six: **log** the decision. So the agent auto-resolves the clean cases, and humans only ever see the hard ones."

**中文:** "对每一笔申诉,agent 都跑同一套流程。第一,读订单和客户。第二,查**冲突**——如果承运商显示'已签收',客户却说'没收到',就停下来升级。第三,如果有**照片**,做真伪验证——疑似 AI 生成或 PS 就升级。第四,给**滥用风险**打分——高风险就升级。第五,否则进入**处置**——给各方案算成本、挑最省且公平的那个,除非金额超过上限。第六,**记录**决策。这样 agent 自动处理干净的案子,人工只看真正难的。"

---

## Slide 5 — The decision engine  *(~30s)*

**EN:** "How does it actually decide? Three pieces. **Abuse risk** combines two scorers: a transparent **scorecard** that gives plain-language reasons, and a learned **decision tree** that gives a probability and its path — we take the stricter of the two. **FinOps cost** prices every resolution and recommends the cheapest one that's still fair. And **guardrails**: a dollar auto-approve cap, idempotency so we never double-refund, and a full audit log. The scorecard tells you *why*, the tree catches *patterns*, the cost model picks the *cheapest fair* outcome."

**中文:** "它到底怎么决策?三块。**滥用风险**结合两个打分器:一个透明的**评分卡**,给出可读的理由;一个学出来的**决策树**,给出概率和判定路径——两者取更严的。**FinOps 成本**给每种处置算成本,推荐最省又公平的那个。还有**护栏**:金额自动批准上限、按订单幂等防重复退款、以及完整审计日志。评分卡告诉你*为什么*,决策树抓*模式*,成本模型选*最省且公平*的结果。"

---

## Slide 6 — Demo ① Auto-resolve (FinOps win)  *(~35s)*

> 💡 可选:在这里切到终端,现场粘贴 claim 1,让大家看 agent 真跑。

**EN:** "Let's see it. A customer's floor lamp arrived with a cracked base, with a photo. The agent pulls the order, verifies the photo is **authentic**, scores risk — **low**. Then it prices the options. Look at the spread: returning this oversized lamp would cost a hundred and forty-six dollars in freight and logistics. But a **partial refund where the customer keeps the lamp costs just twenty-four dollars** — six times cheaper, and the customer doesn't have to ship anything back. So it auto-approves the twenty-four-dollar keep-it refund. Same logic on a lost wall clock — it chooses an eighteen-dollar replacement over a twenty-eight-dollar refund."

**中文:** "来看实际效果。一位客户的落地灯到货时底座裂了,还附了照片。agent 调出订单,验证照片为**真**,风险评分**低**。然后给方案算成本。看这个差距:把这盏大件落地灯退回来,运费加物流要 146 美元;而**让客户留着灯、只退部分款,只要 24 美元**——便宜 6 倍,客户也不用寄回任何东西。于是它自动批准了这笔 24 美元的'留货退款'。丢件的挂钟也是同样逻辑——它选了 18 美元换货,而不是 28 美元全退。"

---

## Slide 7 — Demo ② Escalations  *(~35s)*

> 💡 可选:切到终端跑 claim 2(AI 假图)看它升级。

**EN:** "Now the cases where it should NOT auto-pay — four triggers. **Delivery conflict**: the carrier shows delivered and signed, but the customer says it never came — that conflict goes to a human. **Fake photo**: our forensics flag a damage photo as eighty-eight percent AI-generated — the agent refuses to pay and escalates. **Abuse pattern**: four refunds in thirty days, a sixty-percent refund rate, three prior 'never arrived' claims — and notice, the photo here was actually *real*, but the pattern still escalates. That's defense in depth. And **over the cap**: a thirteen-hundred-dollar sofa exceeds the auto-approve limit — but the agent still does the work and hands the human a recommended five-hundred-nineteen-dollar keep-it option."

**中文:** "再看**不应该**自动赔付的情况——四个触发器。**配送冲突**:承运商显示已签收,客户却说没收到——这种冲突交给人工。**假照片**:我们的取证把一张损坏照片判定为 88% AI 生成——agent 拒绝赔付并升级。**滥用模式**:30 天 4 次退款、退款率 60%、3 次'没收到'前科——注意,这里照片其实是*真的*,但模式依然触发升级,这就是纵深防御。**超额**:一张 1299 美元的沙发超过自动批准上限——但 agent 仍然把活干完,给人工递上一个推荐的 519 美元'留货'方案。"

---

## Slide 8 — Self-improving + close  *(~20s)*

**EN:** "Last thing: every decision — including the human overrides — is logged. Those overrides are free labels. The data-science team retrains the tree with one script and regenerates a single file — **the agent's code never changes.** So the model improves continuously. That's the whole idea: **fair to customers, lowest cost to Wayfair, and smarter every day.** Thank you."

**中文:** "最后:每一个决策——包括人工的改判——都会被记录。这些改判就是免费的标注数据。数据科学团队用一个脚本重训决策树、重新生成一个文件——**agent 的代码一行都不用动。** 模型就这样持续变强。这就是我们的核心理念:**对客户公平、对 Wayfair 最省、而且每天都更聪明。** 谢谢!"

---

## Timing & delivery notes

- Total ≈ **3:40**. If you must cut to ~2 min: keep slides 1, 2, 3, 6, 8; summarize 4–5 in one line; show only the fake-photo escalation on 7.
- The two strongest beats to land hard: **slide 6** ($24 vs $146 keep-it) and **slide 7** (88% AI-generated → escalate). Pause for a beat after each number.
- If presenting live: rehearse switching to the terminal once (slide 6). If the network is shaky, just narrate over the deck — the numbers are on the slide.
- Before you present: `rm decisions.jsonl` for a clean audit trail, and pre-warm with one run so the first live call is fast.
