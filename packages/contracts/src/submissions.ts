export const statuses = {
  pending: "待审核",
  needs_info: "待补充资料",
  approved: "待验证",
  verified: "已收录",
  rejected: "未通过",
} as const;

export type SubmissionStatus = keyof typeof statuses;
export const apiTypes = ["OpenAI 兼容", "Anthropic", "Gemini", "其他"] as const;
export const paymentMethods = [
  "支付宝",
  "微信支付",
  "对公转账",
  "信用卡",
  "PayPal",
  "USDT",
  "其他方式",
] as const;
export const refunds = ["支持退款", "不支持退款", "暂不说明"] as const;
export const invoices = ["可开发票", "不开具发票", "暂不说明"] as const;
export const credentialPattern = /^[0-9a-f]{64}$/;

export interface Progress {
  site_name: string;
  status: SubmissionStatus;
  admin_note: string | null;
  created_at: string;
  updated_at: string;
  expires_at: string;
}

export interface Submission extends Progress {
  id: number;
  website_url: string;
  api_types: string[];
  groups_json: string[];
  description: string | null;
  payment_methods: string[];
  refund_policy: string;
  invoice_policy: string;
  payment_note: string | null;
  email: string;
  qq: string | null;
  extra_info: string | null;
}
