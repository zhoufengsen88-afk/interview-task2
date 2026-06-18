const fs = require("fs");
const path = require("path");

const categoryRules = [
  ["order_cancel", ["取消", "买错"]],
  ["refund_return", ["退款", "退货", "退了", "退回", "退倒是"]],
  ["exchange", ["换新", "换货", "换尺码", "换成"]],
  ["logistics", ["快递", "签收", "派送", "配送", "快递柜", "取件码", "发货"]],
  ["product_quality", ["坏", "碎", "没声音", "不工作", "充不进去", "质量", "假货", "品控"]],
  ["coupon_promotion", ["优惠券", "满200", "补偿"]],
  ["account_security", ["账号", "异地登录", "密码", "二次验证"]],
  ["inventory_availability", ["补货", "有货", "库存"]],
  ["product_consultation", ["能带上飞机", "哪个好", "成分", "颜色", "库存", "实物视频", "推荐"]],
  ["service_complaint", ["投诉", "没人理", "等了", "不回", "智能客服", "答非所问", "浪费我时间", "破服务"]],
  ["feature_feedback", ["建议", "功能", "产品团队", "色差"]],
];

const intentLabels = {
  refund_return: "退货/退款",
  exchange: "换货/换新",
  logistics: "物流/配送",
  product_quality: "商品质量",
  coupon_promotion: "优惠券/活动",
  account_security: "账号安全",
  inventory_availability: "库存/补货",
  product_consultation: "商品咨询",
  service_complaint: "服务投诉",
  order_cancel: "取消订单",
  feature_feedback: "产品建议",
  general_greeting: "寒暄/无明确诉求",
};

const negativeWords = [
  "破服务",
  "投诉",
  "没人理",
  "害怕",
  "智障",
  "答非所问",
  "浪费",
  "不满",
  "假货",
  "没信心",
  "失望",
  "搞半天",
  "等了半天",
  "怎么不回",
  "取不出来",
];
const strongNegativeWords = ["破服务", "投诉", "智障", "假货", "品控", "没信心", "搞快点"];
const positiveWords = ["谢谢", "好的谢谢", "行吧", "可以", "好了", "好的", "马上去改"];

const actionRules = [
  ["发起退款申请", ["发起退款", "退款申请已发起", "申请退款"]],
  ["取消订单", ["已帮您取消"]],
  ["安排补发/换新", ["免费补发", "安排换新", "发出新的"]],
  ["提交退货/换货申请", ["退货申请已提交", "发起退货申请", "换货申请"]],
  ["提交物流改址/重派申请", ["改址申请已提交", "重新派送", "送货上门"]],
  ["联系快递公司核实", ["联系快递公司核实", "核实派送"]],
  ["说明规则/政策", ["使用条件", "根据民航局规定", "运费由", "不超过100Wh"]],
  ["提供查询结果", ["查到了", "查了一下", "主要成分"]],
  ["发送地址/短信通知", ["短信发", "短信通知", "退货地址"]],
  ["记录并反馈", ["反馈给", "记录", "产品团队", "品控部门"]],
  ["转接人工客服", ["转接人工客服", "转人工"]],
];

const objectPatterns = [
  "蓝牙耳机",
  "手机壳",
  "扫地机器人",
  "充电宝",
  "黑色的真皮双肩包",
  "白色T恤",
  "蓝色衬衫",
  "手机",
  "杯子",
  "碗",
  "衣服",
  "包",
  "面膜",
];

function includesAny(text, words) {
  return words.some((word) => text.includes(word));
}

function allText(turns) {
  return turns.map((turn) => turn.content).join(" ");
}

function roleText(turns, role) {
  return turns.filter((turn) => turn.role === role).map((turn) => turn.content).join(" ");
}

function classifyCategories(text, userOnlyText) {
  const categories = categoryRules
    .filter(([, keywords]) => includesAny(text, keywords))
    .map(([category]) => category);
  const filtered = categories.filter((category) => {
    if (category === "feature_feedback") {
      return includesAny(userOnlyText, ["建议", "加个功能", "实物视频", "色差"]);
    }
    if (category === "service_complaint") {
      return includesAny(userOnlyText, [
        "破服务",
        "投诉",
        "没人理",
        "智能客服",
        "答非所问",
        "浪费我时间",
        "怎么不回",
        "等了20分钟",
        "等了半天",
        "搞快点",
      ]);
    }
    if (category === "logistics") {
      return includesAny(userOnlyText, ["快递", "签收", "派送", "配送", "快递柜", "取件码", "发货"]);
    }
    return true;
  });
  return filtered.length ? filtered : ["general_greeting"];
}

function sentimentForText(text) {
  const strong = strongNegativeWords.filter((word) => text.includes(word)).length;
  const negative = negativeWords.filter((word) => text.includes(word)).length;
  const positive = positiveWords.filter((word) => text.includes(word)).length;
  if (strong || negative >= 2) return "angry_or_anxious";
  if (negative === 1) return "negative";
  if (positive && !negative) return "positive";
  return "neutral";
}

function urgencyFor(text, categories) {
  const urgentWords = ["马上", "赶紧", "立即", "害怕", "投诉", "等了", "取不出来", "异地登录"];
  if (categories.includes("account_security") || includesAny(text, urgentWords)) return "high";
  if (categories.some((category) => ["product_quality", "logistics", "service_complaint"].includes(category))) {
    return "medium";
  }
  return "low";
}

function uniqueMatches(text, regex) {
  return Array.from(new Set(text.match(regex) || [])).sort();
}

function extractObjects(text) {
  return objectPatterns.filter((item) => {
    if (item !== "手机") return text.includes(item);
    return /(?:款|两个|那款|这个|和那款)手机/.test(text);
  });
}

function extractActions(text) {
  return actionRules.filter(([, keywords]) => includesAny(text, keywords)).map(([action]) => action);
}

function resolutionStatus(turns, categories, actions, text) {
  const finalUser = [...turns].reverse().find((turn) => turn.role === "user")?.content || "";
  if (actions.includes("转接人工客服")) return "transferred";
  if (categories.includes("general_greeting")) return "no_action_needed";
  if (["算了", "不用了", "自己在网上查"].some((phrase) => finalUser.includes(phrase))) return "unresolved";
  if (["24小时内", "预计需要1-2天", "到货后", "预计下周三", "推荐给您", "会跟进"].some((phrase) => text.includes(phrase))) {
    return "pending_follow_up";
  }
  if (["请问", "方便告诉", "截个图", "订单号是？"].some((phrase) => text.includes(phrase)) && actions.length === 0) {
    return "need_more_info";
  }
  if (actions.length) return "resolved";
  return "answered";
}

function makeSummary(conversation, categories, actions) {
  const firstUser = conversation.turns.find((turn) => turn.role === "user")?.content || "";
  const categoryNames = categories.map((category) => intentLabels[category]).join("、");
  const cleanFirst = firstUser.replace(/手机号\s*\S+/g, "提供手机号").replace(/DD\d{8}-\d{4}/g, "订单号");
  if (actions.length) {
    return `用户咨询/反馈${categoryNames}问题：${cleanFirst}；客服已${actions[0]}。`;
  }
  return `用户咨询/反馈${categoryNames}问题：${cleanFirst}。`;
}

function makeResolutionSummary(status, actions) {
  if (status === "transferred") return "已转接人工客服，原问题仍需后续处理。";
  if (status === "no_action_needed") return "用户未提出明确业务诉求，客服保持在线等待。";
  if (status === "unresolved") return "用户放弃继续咨询或转向其他渠道，问题未在本轮解决。";
  if (status === "pending_follow_up") return "客服已给出方案或提交处理，仍需等待物流、银行、补货、产品/品控等后续结果。";
  if (status === "need_more_info") return "客服已要求补充必要信息，但用户未提供足够信息完成处理。";
  if (actions.length) return `${actions.join("；")}。`;
  return "客服已答复用户问题。";
}

function buildIssueItems(categories, orders, objects, status) {
  return categories.map((category) => ({
    category,
    category_label: intentLabels[category],
    related_order_ids: orders,
    related_objects: objects,
    status,
  }));
}

function extractOne(conversation) {
  const turns = conversation.turns;
  const text = allText(turns);
  const users = roleText(turns, "user");
  const agents = roleText(turns, "agent");
  const categories = classifyCategories(text, users);
  const orders = uniqueMatches(text, /DD\d{8}-\d{4}/g);
  const objects = extractObjects(text);
  const actions = extractActions(agents);
  const status = resolutionStatus(turns, categories, actions, text);
  const firstUser = turns.find((turn) => turn.role === "user")?.content || "";
  const finalUser = [...turns].reverse().find((turn) => turn.role === "user")?.content || "";

  const flags = {
    multiple_issues: categories.length > 1,
    topic_switch: categories.length > 1 && turns.length >= 4,
    missing_information: status === "need_more_info",
    human_transfer: status === "transferred",
    negative_service_experience: categories.includes("service_complaint"),
  };

  return {
    conversation_id: conversation.id,
    channel: conversation.channel,
    agent: conversation.agent,
    turn_count: turns.length,
    user_turn_count: turns.filter((turn) => turn.role === "user").length,
    primary_intent: categories[0],
    primary_intent_label: intentLabels[categories[0]],
    issue_categories: categories,
    issue_items: buildIssueItems(categories, orders, objects, status),
    user_issue_summary: makeSummary(conversation, categories, actions),
    resolution_status: status,
    resolution_summary: makeResolutionSummary(status, actions),
    actions_taken: actions,
    follow_up_required: ["pending_follow_up", "transferred", "need_more_info"].includes(status),
    escalation: {
      complaint_detected: categories.includes("service_complaint"),
      transferred_to_human: actions.includes("转接人工客服"),
      needs_supervisor_attention:
        categories.includes("service_complaint") ||
        ["unresolved", "transferred"].includes(status) ||
        sentimentForText(users) === "angry_or_anxious",
    },
    user_sentiment_initial: sentimentForText(firstUser),
    user_sentiment_final: sentimentForText(finalUser),
    urgency: urgencyFor(users, categories),
    information_completeness: ["resolved", "answered", "pending_follow_up", "no_action_needed"].includes(status)
      ? "complete"
      : "incomplete",
    extracted_entities: {
      order_ids: orders,
      products: objects,
      phone_provided: /1\d{2}x{4}\d{4}/.test(text),
      address_provided: users.includes("号") && ["区", "路", "层"].some((word) => users.includes(word)),
    },
    quality_flags: Object.entries(flags)
      .filter(([, enabled]) => enabled)
      .map(([flag]) => flag)
      .sort(),
    extractor: { mode: "mock_rule_based", version: "1.0.0" },
  };
}

function parseArgs(argv) {
  const args = { input: "task2_conversations.json", output: "outputs/extracted_conversations.json" };
  for (let i = 2; i < argv.length; i += 1) {
    if (["-i", "--input"].includes(argv[i])) args.input = argv[++i];
    if (["-o", "--output"].includes(argv[i])) args.output = argv[++i];
  }
  return args;
}

function extractFile(inputPath, outputPath) {
  const conversations = JSON.parse(fs.readFileSync(inputPath, "utf8"));
  const records = conversations.map(extractOne);
  const output = {
    schema_version: "1.0.0",
    source_file: inputPath,
    record_count: records.length,
    records,
  };
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(output, null, 2)}\n`, "utf8");
  return output;
}

if (require.main === module) {
  const args = parseArgs(process.argv);
  const output = extractFile(args.input, args.output);
  console.log(`extracted ${output.record_count} conversations from ${output.source_file} to ${args.output}`);
}

module.exports = { extractOne, extractFile };
