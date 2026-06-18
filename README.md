# 客服对话 Schema 提取工具

这是一个用于作业 Task 2 的结构化信息提取工具。工具读取 `task2_conversations.json` 中的 25 条客服对话，输出适合客服主管周报使用的结构化 JSON。

当前实现采用 **mock_rule_based** 模式：不依赖真实 LLM API，而是用可复现的规则引擎模拟信息抽取。这样评审时可以直接运行，输出稳定。

## 运行方式

```bash
npm run extract
```

等价命令：

```bash
node extract_schema.js --input task2_conversations.json --output outputs/extracted_conversations.json
```

输出文件：

```text
outputs/extracted_conversations.json
```

## Schema 设计

顶层输出字段：

| 字段 | 类型 | 设计理由 |
| --- | --- | --- |
| `schema_version` | string | 标记结构版本，方便后续演进。 |
| `source_file` | string | 记录来源文件，便于追溯。 |
| `record_count` | number | 快速核对处理数量。 |
| `records` | array | 每条对话的提取结果。 |

每条对话字段：

| 字段 | 类型 | 设计理由 |
| --- | --- | --- |
| `conversation_id` | string | 对话唯一标识，便于回查原文。 |
| `channel` / `agent` | string | 支持按渠道、客服做周报统计。 |
| `turn_count` / `user_turn_count` | number | 衡量对话长度和处理成本。 |
| `primary_intent` / `primary_intent_label` | string | 给主管提供主要问题分类。 |
| `issue_categories` | string[] | 支持多诉求、多标签场景。 |
| `issue_items` | object[] | 将每个诉求拆成独立条目，关联订单、商品和状态。 |
| `user_issue_summary` | string | 用一句话概括用户诉求和客服动作。 |
| `resolution_status` | enum | 判断是否解决：`resolved`、`pending_follow_up`、`unresolved`、`transferred`、`need_more_info`、`answered`、`no_action_needed`。 |
| `resolution_summary` | string | 简述处理结果，方便周报引用。 |
| `actions_taken` | string[] | 提取客服执行动作，如退款、换新、联系快递、记录反馈。 |
| `follow_up_required` | boolean | 标记是否需要后续跟进。 |
| `escalation` | object | 标记投诉、转人工、是否需要主管关注。 |
| `user_sentiment_initial` / `user_sentiment_final` | enum | 观察用户情绪变化：`neutral`、`positive`、`negative`、`angry_or_anxious`。 |
| `urgency` | enum | 区分高、中、低优先级。 |
| `information_completeness` | enum | 判断信息是否足够处理。 |
| `extracted_entities` | object | 提取订单号、商品、手机号、地址等实体。 |
| `quality_flags` | string[] | 标记多诉求、话题切换、转人工、信息缺失、服务负体验等复杂情况。 |
| `extractor` | object | 记录提取模式和版本。 |

## 任务拆解

1. 读取原始 JSON，对每条对话拼接用户文本、客服文本和全量文本。
2. 使用关键词规则识别意图分类、动作、实体、情绪和紧急程度。
3. 根据客服动作、最后一轮用户态度和等待类表达判断解决状态。
4. 将多诉求对话拆成 `issue_items`，同时保留整条对话级别的总状态。
5. 输出稳定的结构化 JSON，便于后续人工抽检或周报统计。

## 边界情况处理策略

- 多诉求：保留多个 `issue_categories`，并在 `issue_items` 中逐项展开，例如 `conv_06` 同时包含退货和物流查询。
- 转人工：识别“转接人工客服”等动作，状态标记为 `transferred`，并要求后续跟进，例如 `conv_16`。
- 话题切换：当一条对话出现多个类目且轮次较多时，加入 `topic_switch` 标记。
- 信息缺失：如果客服要求订单号、型号、截图等必要信息，但没有完成处理，状态标记为 `need_more_info`，例如 `conv_12`。
- 投诉/负面体验：识别“投诉”“没人理”“智能客服答非所问”“怎么不回”等表达，写入 `escalation.needs_supervisor_attention`。
- 无明确诉求：寒暄类对话标记为 `no_action_needed`，例如 `conv_10`。
- 待后续结果：物流核实、银行到账、补货通知、品控反馈等标记为 `pending_follow_up`。

## 人工抽检

人工抽检 5 条对话，检查主要意图、解决状态、情绪/升级标记是否合理。

| 对话 | 预期 | 工具输出 | 是否准确 |
| --- | --- | --- | --- |
| `conv_06` | 退货 + 物流双诉求，已答复 | `refund_return, logistics`，`resolved` | 是 |
| `conv_12` | 商品比较信息不足，用户放弃 | `product_consultation`，`unresolved` | 是 |
| `conv_16` | 要求转人工，退款问题待处理 | `refund_return`，`transferred` | 是 |
| `conv_20` | 质量问题 + 退款 + 品控跟进，强负面 | `refund_return, product_quality, coupon_promotion`，`pending_follow_up`，主管关注 | 是 |
| `conv_25` | 等待过久导致流失，未解决 | `service_complaint`，`unresolved` | 是 |

抽检准确率：`5 / 5 = 100%`。

说明：这是基于 5 条人工抽检样本的准确率，不代表全量真实业务场景准确率。规则型 mock 的优点是稳定、可解释；缺点是对未覆盖措辞的泛化能力弱。生产环境可将 `extractOne` 替换为 LLM 调用，并沿用当前 JSON Schema 做结构化约束。

## AI 工具使用情况

本实现由 AI 辅助完成 schema 设计、规则提取逻辑、README 和抽检报告撰写。提取阶段没有调用真实 LLM API，运行时不需要网络和 API Key。
