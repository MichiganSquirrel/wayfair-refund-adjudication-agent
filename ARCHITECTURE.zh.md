# Wayfair 退款裁决 Agent —— 项目架构文档（中文）

> 一个自主 agent：对每一笔退款申诉，做出**对客户公平、对公司最省**的处置，或在规则要求时**升级给人工**；全程记录决策供数据科学团队持续优化模型。
> 技术底座：Subconscious `tim-qwen3.6-27b`（OpenAI 兼容）+ 客户端 ReAct 循环 + 进程内 MCP 工具。

---

## 目录

1. [项目概述与业务主张](#1-项目概述与业务主张)
2. [核心架构理念（必读）](#2-核心架构理念必读)
3. [系统架构图](#3-系统架构图)
4. [一次裁决的完整生命周期](#4-一次裁决的完整生命周期)
5. [目录与文件逐一说明](#5-目录与文件逐一说明)
6. [业务逻辑详解](#6-业务逻辑详解)
7. [六个演示场景](#7-六个演示场景)
8. [怎么跑 Demo](#8-怎么跑-demo)
9. [扩展点](#9-扩展点)
10. [生产化改造清单](#10-生产化改造清单)
11. [技术栈](#11-技术栈)

---

## 1. 项目概述与业务主张

Wayfair 每年服务 2200 万客户、约 120 亿美元营收，退款与退货是客服 + 财务运营（FinOps）的交叉地带。本项目用一个 agent 系统自动化"退款裁决"：

**核心主张：不要问"该退多少钱"，而要问"哪种处置方式在让客户满意的前提下对公司成本最低"。**

Wayfair 卖大件家居，**把笨重商品退回来的物流成本常常高于商品本身**。所以"留货 + 部分退款"或"店铺积分"往往比"全额退款 + 退货"更省钱，且客户体验更好。这正是 FinOps 与客服双赢的切入点。

三件事构成完整故事：

| 维度 | 做法 |
|---|---|
| **省钱（FinOps）** | 对每种处置方式计算公司期望成本，推荐最省且合规、对客户公平的那个。 |
| **风控 + 人机协作** | 四类升级触发器——数据冲突、可疑证据（AI 假图）、abuse 模式、金额超上限——只把真正需要人的案子交给人。 |
| **可解释 + 自我提升** | 透明评分卡给每个决策一个"为什么"；决策树给一个概率；所有决策（含人工改判）落审计日志，DS 团队重训模型后只替换一个文件，agent 代码不动。 |

---

## 2. 核心架构理念（必读）

整个设计源于 Subconscious 平台的一个关键约束：

> **Subconscious 的推理端点是 OpenAI 兼容的（`https://api.subconscious.dev/v1`，模型 `subconscious/tim-qwen3.6-27b`），但它不接受 `tools` 字段，没有服务端的 function-calling。**

因此工具调用必须在**客户端**完成。这带来一个干净的分层：

```
┌─────────────────────────────────────────────────────────────┐
│  大脑（推理）  =  Subconscious TIM 模型                        │
│  ——决定下一步调哪个工具、何时给出最终裁决                       │
└───────────────────────────┬─────────────────────────────────┘
                            │ OpenAI Chat Completions 协议
                            │ response_format = 强制 JSON
                            ▼
┌─────────────────────────────────────────────────────────────┐
│  ReAct 循环（src/agent/loop.ts）—— 我们自己在客户端跑          │
│  Reason（问模型）→ Act（调工具）→ Observe（喂回结果）→ 循环     │
└───────────────────────────┬─────────────────────────────────┘
                            │ MCP 协议（stdio）
                            ▼
┌─────────────────────────────────────────────────────────────┐
│  工具（后端）= 进程内 MCP server（src/tools/refund.ts）        │
│  6 个工具 = 订单/客户/证据/风险/成本/记录                      │
└─────────────────────────────────────────────────────────────┘
```

要点：

- **模型只输出结构化 JSON**：每一轮要么 `{"action":"tool_call","tool":...,"arguments":...}`，要么 `{"action":"final_answer","content":...}`。靠 `response_format: json_schema` 强约束，循环永远不用去"猜"模型意图（见 `src/agent/loop.ts` 的 `RESPONSE_FORMAT`）。
- **工具是进程内 MCP server**：不需要公网 URL、不需要隧道、不需要部署。CLI 启动时把每个工具文件作为一个 stdio 子进程拉起（`npx tsx`/`node`），CLI 自己是 MCP client。
- **加一个工具 = 写一个文件 + 注册一行**。SOP（agent 的行为准则）集中在 `src/prompt.ts` 一个字符串里。

> 这种"小而显式、自己掌控的循环"胜过"看不见摸不着的黑盒"——也是这个 starter 的设计哲学。哪天 Subconscious 上了原生 tool-calling，只需重写 `src/agent/loop.ts` 一个文件，其它都不动。

---

## 3. 系统架构图

```
                      你（输入一条退款申诉）
                              │
        ┌─────────────────────▼──────────────────────┐
        │  sub CLI  (src/index.tsx, commander)         │
        │   ├─ sub                → 交互式 REPL          │
        │   ├─ sub adjudicate "…" → 一次性 headless ⭐   │
        │   ├─ sub config / init  → 配置与首次设置        │
        └─────────────────────┬──────────────────────┘
                              │
        ┌─────────────────────▼──────────────────────┐
        │  ReAct 循环  src/agent/loop.ts               │
        │  ─ 组装 system prompt（SOP + 工具清单）        │
        │  ─ 循环：调模型 → 解析 JSON → 调工具 → 喂回      │
        │  ─ maxSteps=12 兜底防死循环                    │
        └──────┬───────────────────────────┬──────────┘
               │ OpenAI 协议                │ MCP / stdio
               ▼                           ▼
   ┌───────────────────────┐   ┌──────────────────────────────────┐
   │ Subconscious TIM 模型  │   │ McpManager  src/mcp/client.ts      │
   │ tim-qwen3.6-27b        │   │  连接并扁平化工具为 refund__<tool>  │
   │ (src/lib/client.ts)    │   └───────────────┬──────────────────┘
   └───────────────────────┘                   │ 拉起 stdio 子进程
                                               ▼
                        ┌───────────────────────────────────────────┐
                        │  退款工具集  src/tools/refund.ts （6 个工具）│
                        │  ┌─────────────────────────────────────┐  │
                        │  │ get_order             订单 / 承运商状态 │  │
                        │  │ get_customer_history  客户历史特征     │  │
                        │  │ verify_image          证据真伪（mock） │  │
                        │  │ assess_refund_risk    评分卡 + 决策树   │  │
                        │  │ get_resolution_options FinOps 成本测算 │  │
                        │  │ record_decision       写审计日志        │  │
                        │  └─────────────────────────────────────┘  │
                        └───────────┬───────────────────┬───────────┘
                                    │                   │
              ┌─────────────────────▼──┐   ┌────────────▼─────────────────┐
              │ 数据 src/tools/         │   │ 模型 src/tools/               │
              │  refundData.ts          │   │  abuseModel.ts (评分卡+融合)   │
              │  （客户/订单/证据/政策）  │   │  abuseTree.ts  (训练出的树) ⭐ │
              └─────────────────────────┘   └──────────────▲───────────────┘
                                                          │ 生成
                                            train_abuse_model.py（纯 Python）
                                                          ▲
                                                          │ 重训自
                                              decisions.jsonl（审计日志，含人工改判）
```

---

## 4. 一次裁决的完整生命周期

以**场景 1（破损台灯，自动处理）**为例，逐步对应到代码：

| 步 | 发生了什么 | 代码位置 |
|---|---|---|
| 0 | 你运行 `sub adjudicate "customer C1003, order ORD-5582, 台灯破损, evidence photo_lamp_01"` | `src/commands/adjudicate.ts` |
| 1 | 加载配置、解析 API key、创建 OpenAI client（指向 Subconscious） | `lib/config.ts` → `lib/client.ts` |
| 2 | 启动 `McpManager`，拉起 `refund.ts` 等工具子进程，把工具扁平化为 `refund__get_order` 等 | `mcp/client.ts` `connectAll` |
| 3 | 组装 system prompt：**SOP（PERSONA）+ 每个工具的名字/描述/JSON schema** | `prompt.ts` `buildSystemPrompt` |
| 4 | 进入 ReAct 循环。第 1 轮：模型读 SOP，输出 `{"action":"tool_call","tool":"refund__get_order",...}` | `agent/loop.ts` |
| 5 | 循环执行该工具 → 返回订单 JSON（承运商=已送达、oversized、$59.99）→ 作为下一轮 user 消息喂回 | `mcp/client.ts` `callTool` |
| 6 | 模型按 SOP 依次调用：`get_customer_history`（好客户）→ `verify_image`（AUTHENTIC）→ `assess_refund_risk`（LOW）→ `get_resolution_options`（推荐留货+退 $24） | `refund.ts` 各工具 |
| 7 | 模型调 `record_decision`（outcome=auto_resolved, $24, 含成本理由）→ 追加一行到 `decisions.jsonl` | `refund.ts` `record_decision` |
| 8 | 模型输出 `{"action":"final_answer","content":"...$24 退款让你留着灯..."}`，循环结束 | `agent/loop.ts` |
| 9 | headless 命令把 `→工具 / ←结果 / ✅决策` 打印到终端 | `adjudicate.ts` `onEvent` |

> 每一轮模型只能调一个工具、看到结果后再决定下一步——这就是 ReAct（Reason→Act→Observe）。整个流程通常 5–6 次工具调用、~6 秒完成。

---

## 5. 目录与文件逐一说明

图例：⭐ = 本项目新增/生成；◦ = starter 原生脚手架（理解即可，基本不用动）。

```
hack-cli-starter/
├── src/
│   ├── index.tsx              ◦ CLI 入口：commander 注册所有子命令；裸 `sub` = 默认 chat
│   ├── prompt.ts              ⭐ PERSONA = 裁决 SOP（agent 行为准则）+ buildSystemPrompt（把工具渲染进 system 消息）
│   │
│   ├── agent/
│   │   └── loop.ts            ◦ ★核心★ ReAct 循环；response_format 强制 JSON；maxSteps=12；发出 AgentEvent
│   │
│   ├── lib/
│   │   ├── client.ts          ◦ 创建 OpenAI client，指向 Subconscious base_url
│   │   ├── config.ts          ◦ 配置 schema（apiKey/baseUrl/model/enableThinking）；读 .env；conf 持久化；resolveApiKey
│   │   └── servers.ts         ◦ McpServer 类型 + bundledToolServer（本地 stdio 工具）+ serverFromUrl（远程 MCP）
│   │
│   ├── mcp/
│   │   └── client.ts          ◦ McpManager：connectAll/connect/getTools/callTool/close；工具扁平化为 <server>__<tool>
│   │
│   ├── commands/
│   │   ├── index.ts           ⭐(改) 命令注册表；已加入 registerAdjudicate
│   │   ├── chat.tsx           ◦ 默认 `chat` 命令：接线 client+mcp，渲染 Ink REPL
│   │   ├── adjudicate.ts      ⭐ `sub adjudicate "<claim>"`：一次性 headless 裁决，打印工具轨迹+决策（demo/验证用）
│   │   ├── config.ts          ◦ `sub config`：查看/设置配置
│   │   ├── init.ts            ◦ `sub init`：首次设置、存 API key
│   │   └── _template.ts       ◦ 新建命令的模板
│   │
│   ├── components/
│   │   ├── Chat.tsx           ◦ Ink REPL UI：把 AgentEvent 渲染成带色条目（→工具黄/←结果灰/sub 品红/错误红）；/clear；Ctrl-C；历史
│   │   └── Banner.tsx         ◦ 启动横幅（显示模型/工具数/server 数）
│   │
│   ├── slashCommands/
│   │   ├── index.ts           ◦ slash 命令注册表 + 分发器
│   │   ├── help.ts            ◦ /help
│   │   ├── tools.ts           ◦ /tools 列出已连接工具
│   │   ├── clear.ts           ◦ /clear 清空上下文
│   │   ├── exit.ts            ◦ /exit
│   │   ├── types.ts           ◦ SlashCommand / SlashContext 类型
│   │   └── _template.ts       ◦ 新建 slash 命令的模板
│   │
│   └── tools/
│       ├── index.ts           ⭐(改) 工具注册表：filesystem（保留未用）+ refund ⭐
│       ├── refund.ts          ⭐ ★核心★ 退款工具集：一个 MCP server 挂 6 个工具
│       ├── refundData.ts      ⭐ Mock 后端：客户/订单/证据/政策表/退运费/部分退比例（含类型定义）
│       ├── abuseModel.ts      ⭐ Abuse 风险：评分卡（可解释）+ 决策树走树 + 融合
│       ├── abuseTree.ts       ⭐(生成) 由 Python 训练导出的决策树 + 元数据（不要手改）
│       ├── filesystem.ts      ◦ 内置示例工具（保留但 SOP 不会用它）
│       └── weather.ts         ◦ 内置示例工具（已从注册表移除，仅留作参考）
│
├── train_abuse_model.py       ⭐ 纯 Python（零依赖）训练 depth-3 CART → 生成 abuseTree.ts
├── run-demo.sh                ⭐ 一键把 6 个场景跑完 + 打印审计日志
├── mcptest.mjs                ⭐ 离线测试 MCP 工具层（真子进程，免 API key）
├── selftest.mjs               ⭐ 离线测试业务逻辑（风险分 + FinOps 数字，免 API key）
├── decisions.jsonl            ⭐(运行时生成) 审计日志，每行一个决策
├── DEMO.md                    ⭐ 演示脚本：6 条 claim 原文 + 60 秒讲稿
├── ARCHITECTURE.zh.md         ⭐ 本文件
├── ARCHITECTURE.en.md         ⭐ 英文版
│
├── package.json               ◦ 依赖与脚本（build/dev/start/typecheck）
├── tsconfig.json              ◦ TS 配置：NodeNext + ESM + strict（相对 import 必须带 .js）
├── .env / .env.example        ◦ SUBCONSCIOUS_API_KEY 放这里（.env 已被 .gitignore 忽略）
├── README.md                  ◦ starter 自带说明
└── dist/                      ◦(生成) tsc 编译产物；`sub`/headless 运行的就是这里
```

### 你真正需要理解/改动的只有 5 个文件

| 文件 | 作用 | 你会怎么改 |
|---|---|---|
| `src/prompt.ts` | agent 的裁决 SOP | 调整裁决步骤、升级规则、话术 |
| `src/tools/refund.ts` | 6 个工具的实现 | 加/改工具逻辑 |
| `src/tools/refundData.ts` | mock 数据 + 政策 + 成本参数 | 改政策、退运费、部分退比例、加客户/订单 |
| `src/tools/abuseModel.ts` | 评分卡 + 树融合 | 调评分卡权重/阈值 |
| `train_abuse_model.py` | 训练决策树 | 改特征/标注过程后重训 |

---

## 6. 业务逻辑详解

### 6.1 裁决 SOP（写在 `src/prompt.ts` 的 PERSONA 里）

agent 对每条申诉**按顺序**执行，命中升级条件就停：

```
1. get_order(order_id) + get_customer_history(customer_id)
   记录承运商状态 carrier_status 与是否有签收 signature_on_delivery。

2. 【冲突检查】客户说"没收到"，但承运商=delivered（尤其有签收）
   → 数据冲突，不自动处理 → 升级（记录 outcome=escalated_to_human）→ 停。

3. 【证据检查】申诉带照片（evidence ref）→ verify_image
   → 若 SUSPECT（疑似 AI 生成/篡改）→ 升级 → 停。

4. 【风险检查】assess_refund_risk(customer_id)
   → 若 risk_band=HIGH 或 recommend_escalate=true → 升级 → 停。

5. 【处置】get_resolution_options(order_id, condition)
   → 若 exceeds_auto_approve_cap=true（金额超上限）→ 升级；
   → 否则选 recommended（最省 + 合规 + 对客户公平）。

6. record_decision(...)  ← 自动处理或升级都必须先记录，再给最终答复。
```

硬规则：升级和自动处理**都**必须调用一次 `record_decision`；同一 `order_id` 不重复批准（幂等）；最终答复要含决策、金额、一句客户能接受的理由（升级则说明触发器 + 人工该核查什么）。

### 6.2 六个工具（`src/tools/refund.ts`）

| 工具 | 入参 | 返回 | 备注 |
|---|---|---|---|
| `get_order` | `order_id` | 商品、价格、尺寸等级、承运商状态、签收 | 冲突检测的事实来源 |
| `get_customer_history` | `customer_id` | 账龄、累计单/累计价值、退款次数与比率、"没收到"次数、abuse 标记 | 风险特征来源 |
| `verify_image` | `evidence_ref` | exif、AI 生成概率、篡改分、verdict、escalate | **mock**；生产换 C2PA + 取证检测 |
| `assess_refund_risk` | `customer_id` | risk_band、recommend_escalate、scorecard{score,reasons}、model{prob,path,meta} | 评分卡 + 树融合 |
| `get_resolution_options` | `order_id`, `condition` | 每个合规处置的公司成本、上限、是否超限、推荐项、政策备注 | **FinOps 核心** |
| `record_decision` | `order_id,customer_id,outcome,resolution?,refund_amount_usd?,rationale` | 写入确认 | 追加一行到 `decisions.jsonl` |

每个工具是一个标准 MCP `registerTool`（名字 + 描述 + Zod 入参 schema + handler）。返回都是 `{content:[{type:"text",text: JSON}]}`。**注意：工具文件里禁止 `console.log`**（stdin/stdout 是 MCP 协议通道），调试用 `console.error`。

### 6.3 Abuse 风险模型（`src/tools/abuseModel.ts`）

两个打分器并存，故意为之：

**(a) 评分卡 `scorecard()`** —— 手写加权规则，完全透明、可审计、永远给出可读"理由"：

| 信号 | 加分 |
|---|---|
| 30 天退款数 ≥ 2 | `+min(40, (n−1)×20)` |
| 退款率 ≥ 50% | +35（≥30% 则 +20） |
| 历史"没收到"次数 ≥ 2 | `+min(45, n×18)` |
| 账龄 < 60 天 | +15 |
| 终身价值 ≥ $1500 | −10（受信任客户） |

分档：`≥60 HIGH / ≥30 MEDIUM / else LOW`。

**(b) 决策树 `treeProbability()`** —— `abuseTree.ts` 里的 depth-3 CART（由 Python 训练并导出为数据）。走树时记录决策路径，可审计。实际学出来的规则：

```
若 历史"没收到"次数 ≤ 0.5:
    若 退款率 ≤ 0.9:
        若 30天退款 ≤ 0.5  → abuse 概率 0.106  (n=432)
        否则               → 0.395            (n=81)
    否则(退款率>0.9)       → 0.811            (n=37)
否则(有"没收到"历史):
    若 退款率 ≤ 0.103      → 0.444            (n=90)
    否则:
        若 终身价值 ≤ 1502 → 0.900            (n=40)   ← 低价值 + 有"没收到" = 高度可疑
        否则               → 0.550            (n=20)   ← 高价值客户被保护
```

元数据：700 条合成样本、训练准确率 0.803、基线 abuse 率 0.279；特征重要度 `退款率 0.437 / "没收到"次数 0.396 / 30天退款 0.130 / 终身价值 0.037 / 账龄 0`。

**(c) 融合 `assessRisk()`** —— `risk_band = max(评分卡档, 树档)`（取更严的）；`recommend_escalate = (risk_band==HIGH)`。树档：`p≥0.6 HIGH / ≥0.3 MEDIUM / else LOW`。

> **特征 schema 是三方契约**：`train_abuse_model.py`、`refundData.ts` 的客户字段、`abuseModel.ts` 的评分卡必须用同一组特征名：`refund_count_30d, refund_rate, account_age_days, delivered_not_received_claims, lifetime_value`。

### 6.4 FinOps 成本模型（`src/tools/refund.ts` 的 `priceResolutions`）

设 `P`=客户付款价、`C`=COGS、`S`=退运费（按尺寸：parcel $9 / oversized $85 / freight $180）。**"公司成本"= 现金支出 + 价值损失 − 价值回收**：

| 处置 | 公司成本公式 | 直觉 |
|---|---|---|
| `full_refund` | `P` | 全额退、客户留货（破损件不值得拉回来） |
| `partial_refund_keep` | `P × 部分退比例` | 留货，无退货物流。比例：破损/瑕疵 0.4，描述不符 0.3，改主意 0.25 |
| `return_refund` | `P + S + 8 − C×0.3` | 退运费 + 质检 $8 − 残值回收；**大件常最贵** |
| `replacement` | `C + S` | 重发：成本 + 出库运费 |
| `store_credit` | `P × 0.82` | 积分比现金便宜（留存毛利/部分不兑付） |

`get_resolution_options` 只在**政策允许的集合**里算，按成本升序排，`recommended` 取最省的那个；若 `P > 自动批准上限` 则 `exceeds_auto_approve_cap=true`，SOP 要求升级人工。

> **王炸示例（破损台灯 $59.99 oversized）**：留货+退 `$24` ◀ 推荐 ｜ 积分 `$49.19` ｜ 全退 `$59.99` ｜ 换货 `$107` ｜ 退货退款 `$146.39`。留货比退货便宜 **6 倍**。

### 6.5 政策引擎（`src/tools/refundData.ts` 的 `POLICY`）

按申诉原因（condition）配置：允许的处置集合、自动批准上限、是否客户承担退运费、备注。

| condition | 允许的处置 | 上限 | 备注 |
|---|---|---|---|
| `damaged_on_arrival` | full / partial+keep / return / replacement / credit | $200 | 需照片证据 |
| `defective` | 同上 | $200 | 优先换货 |
| `not_as_described` | return / partial+keep / credit | $150 | 核对商品描述 |
| `changed_mind` | return / credit | $100 | 客户付退运费 |
| `never_arrived` | full / replacement | $200 | **若承运商=已送达 → 升级（可能冲突/门口失窃）** |

### 6.6 数据模型（`src/tools/refundData.ts`）

- **Customer**：id、姓名、账龄、累计单数/价值、30天/365天退款数、退款率、"没收到"次数、abuse 标记。（6 个：C1001–C1006）
- **Order**：id、客户、商品（sku/名称/品类/价格/COGS/尺寸等级）、下单日、承运商状态、送达日、是否签收。（6 个：ORD-5582/5540/5611/5630/5655/5700）
- **Evidence**：ref、是否有 EXIF、AI 生成概率、篡改分、备注。（4 个，含 1 张"AI 假图" `photo_sofa_ai`）
- **POLICY / RETURN_SHIPPING / PARTIAL_RATE**：政策表、退运费表、部分退比例表。

### 6.7 审计与反馈闭环

`record_decision` 把每个决策（输入、处置、金额、理由、时间戳）追加到 `decisions.jsonl`。这串成"模型自我提升"的闭环：

```
agent 决策 + 人工改判  ──写入──▶  decisions.jsonl  ──作为带标注数据──▶
   train_abuse_model.py 重训  ──生成──▶  abuseTree.ts  ──▶  agent 直接用新模型（代码不动）
```

人工改判尤其宝贵：它们是"免费的标注"，正好纠正模型的错判。

---

## 7. 六个演示场景

| # | 申诉 | 客户/订单 | agent 路径 | 结果 |
|---|---|---|---|---|
| 1 | 破损台灯 | C1003 / ORD-5582 | 订单→客户→验图✓→风险 LOW→方案 | **自动：留货+退 $24**（省 $36 vs 全退；避 $85 退运费） |
| 2 | 丢件挂钟 | C1002 / ORD-5540 | 订单(lost)→客户→风险→方案（自动跳过验图，因无照片） | **自动：换货 $18**（< $28 全退） |
| 3 | 地毯"没收到" | C1004 / ORD-5611 | 订单(已签收!)→客户→**立即升级** | **升级：数据冲突** |
| 4 | 沙发套 AI 假图 | C1006 / ORD-5630 | 订单→客户→验图(SUSPECT 0.88)→**升级** | **升级：可疑证据** |
| 5 | 床头柜瑕疵(惯犯) | C1005 / ORD-5655 | 订单→客户→验图✓**真图**→风险 HIGH(135)→**升级** | **升级：abuse 模式**（照片真但模式可疑） |
| 6 | $1299 沙发(好客户) | C1001 / ORD-5700 | 订单→客户→验图✓→风险 LOW→方案(超上限)→**升级** | **升级：超 $200 上限**（仍先算好 $519.6 推荐给人工） |

三个值得讲的"涌现行为"：**场景 2** agent 自己跳过验图（无照片）= 在推理而非死跑脚本；**场景 5** 照片为真仍因 abuse 模式升级 = 纵深防御；**场景 6** 升级时仍先算好最省方案递给人工 = FinOps 活 agent 干了。

---

## 8. 怎么跑 Demo

### 8.0 前置

- Node ≥ 20、Python 3（仅重训模型时需要，零三方依赖）。
- 一个 Subconscious API key：<https://www.subconscious.dev/platform>

### 8.1 安装 + 配置 key + 编译

```bash
cd ~/wayfair-refund-agent/hack-cli-starter

# 安装依赖（若 ~/.npm 缓存权限报错，用临时缓存目录绕过）
npm install --cache /tmp/wf-npm-cache

# 放入 API key（.env 会被自动读取，且已被 .gitignore 忽略）
printf 'SUBCONSCIOUS_API_KEY=sk-你的key\n' > .env

# 编译
npm run build
```

### 8.2 跑 Demo（四种方式，任选）

```bash
# A) 一键跑完 6 个场景 + 打印审计日志（最适合现场，~34 秒）
bash run-demo.sh

# B) 单个场景，headless（轨迹清晰、可复跑、可截图）
node dist/index.js adjudicate "Adjudicate a refund: customer C1003, order ORD-5582. The customer says their floor lamp arrived with a cracked base and uploaded a photo, evidence ref photo_lamp_01."

# C) 交互式 REPL（"对话感"最强，现场粘贴 claim）
npm run dev            # 开发模式，免 build
# 或： npm run build && npm link && sub

# D) 看审计日志
cat decisions.jsonl
```

> `DEMO.md` 里有全部 6 条 claim 原文 + 60 秒讲稿。`sub adjudicate --thinking "<claim>"` 可开启扩展思考（模型若跳步可作兜底）。

### 8.3 重训决策树（可选，讲"自我提升"时演示）

```bash
python3 train_abuse_model.py     # 重新生成 src/tools/abuseTree.ts，并打印学到的规则
npm run build                    # 让新模型生效
```

### 8.4 免 key 的离线自检（验证逻辑/工具层）

```bash
node selftest.mjs    # 风险分 + FinOps 数字（纯逻辑）
node mcptest.mjs     # 真实拉起 refund.js 子进程、走 MCP 协议调每个工具
```

### 8.5 排障

| 现象 | 原因 / 解法 |
|---|---|
| `Cannot find type definition file for 'node'` | devDeps 没装。`npm install --include=dev --cache /tmp/wf-npm-cache` |
| `npm ERR! EACCES ... _cacache` | `~/.npm` 缓存权限坏了。加 `--cache /tmp/wf-npm-cache` |
| `No Subconscious API key found` | 没设 key。写 `.env` 或 `export SUBCONSCIOUS_API_KEY=...` |
| agent 跳步/不按 SOP | 给 `adjudicate`/`chat` 加 `--thinking`；或收紧 `src/prompt.ts` 的 SOP 措辞 |
| 工具报 stdio 相关错 | 工具文件里别用 `console.log`，改 `console.error` |

---

## 9. 扩展点

| 想做 | 怎么做 |
|---|---|
| **加一个工具** | 在 `src/tools/refund.ts` 里 `server.registerTool(...)` 加一段；SOP 里若需要就提一句 |
| **加一个独立工具 server** | 抄 `weather.ts` → 新文件 → 在 `src/tools/index.ts` 加 `bundledToolServer("name","file")` |
| **接远程 MCP 工具** | `src/tools/index.ts` 加 `serverFromUrl("https://.../mcp", "name", "token")` |
| **改裁决流程/话术** | 改 `src/prompt.ts` 的 PERSONA |
| **改政策/退运费/部分退比例** | 改 `src/tools/refundData.ts` 的 `POLICY` / `RETURN_SHIPPING` / `PARTIAL_RATE` |
| **调风险阈值** | 改 `src/tools/abuseModel.ts` 的评分卡权重与分档阈值 |
| **换/重训模型** | 改 `train_abuse_model.py` 的特征或标注过程 → 重训 → rebuild |
| **加 CLI 子命令 / slash 命令** | 抄 `commands/_template.ts` 或 `slashCommands/_template.ts` + 注册一行 |
| **换模型 / 开思考** | `sub config set model ...` / `sub config set enableThinking true`，或运行时 `--model/--thinking` |

---

## 10. 生产化改造清单

当前是 hackathon MVP，以下为生产前要替换/加固的点：

- **图片取证**：`verify_image` 现为查表 mock。生产应接 C2PA 来源认证 + 真实 AI/篡改检测器。
- **数据接入**：`refundData.ts` 是内存 mock。换成订单服务、CRM、政策引擎、库存/物流估价的真实 API（MCP 工具可直接发 HTTP）。
- **政策引擎**：现为静态表。生产可对接规则引擎/合规系统，并做版本化与审批。
- **幂等与并发**：`record_decision` 现为追加文件。生产用事务型存储 + 按 `order_id` 去重，防重复退款。
- **审计与隐私**：`decisions.jsonl` 要进合规留存系统;注意 PII 脱敏。
- **可观测性**：给工具调用加埋点、延迟、成功率;给升级加 SLA。
- **越权与金额护栏**：现有 $200/品类上限是第一道护栏;生产分级授权 + 双人复核大额。
- **人机交接**：升级现仅写日志。生产对接工单系统，把"结构化交接包"推给人工坐席。
- **回归测试**：`selftest.mjs`/`mcptest.mjs` 是雏形;补一套金标准用例做 CI。

---

## 11. 技术栈

| 层 | 技术 |
|---|---|
| 模型 | Subconscious **TIM**（Thread Inference Model）`tim-qwen3.6-27b`，OpenAI 兼容端点 |
| Agent 循环 | 自研客户端 ReAct（`agent/loop.ts`），`response_format: json_schema` 强约束 |
| 工具协议 | **MCP**（Model Context Protocol），stdio 传输，进程内子进程 |
| CLI / TUI | `commander` + `ink` + `ink-text-input` + `ink-spinner`（React 渲染终端） |
| 模型 client | 官方 `openai` SDK（指向 Subconscious base_url） |
| 校验 / 配置 | `zod` + `conf` |
| 决策树训练 | 纯 Python 3 标准库（自写 depth-3 CART，零三方依赖） |
| 语言 / 构建 | TypeScript（NodeNext + ESM + strict），`tsc` 编译，`tsx` 跑 dev |

---

*文档对应当前代码状态；改了代码记得同步更新本文件与 `ARCHITECTURE.en.md`。*
