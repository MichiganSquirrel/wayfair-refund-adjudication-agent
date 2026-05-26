// 👉 MOCK BACKEND — the data the Refund Adjudication Agent queries through tools.
// In production these are calls to the Orders service, the Customer/CRM service,
// the policy engine, and an evidence/forensics service. Here they're typed,
// hand-authored fixtures so the demo is deterministic and every code path is covered.

export type WeightClass = "parcel" | "oversized" | "freight";
export type Condition =
  | "damaged_on_arrival"
  | "defective"
  | "not_as_described"
  | "changed_mind"
  | "never_arrived";

export interface Customer {
  id: string;
  name: string;
  account_age_days: number;
  lifetime_orders: number;
  lifetime_value: number;
  refund_count_30d: number;
  refund_count_365d: number;
  refund_rate: number; // refunds / orders, 0..1
  delivered_not_received_claims: number; // prior "it never arrived" claims (strong abuse signal)
  prior_abuse_flags: number;
}

export interface OrderItem {
  sku: string;
  name: string;
  category: string;
  price: number; // what the customer paid
  cogs: number; // Wayfair's cost of goods
  weight_class: WeightClass;
}

export interface Order {
  id: string;
  customer_id: string;
  item: OrderItem;
  order_date: string;
  carrier_status: "delivered" | "in_transit" | "lost" | "return_to_sender";
  delivery_date: string | null;
  signature_on_delivery: boolean;
}

export interface Evidence {
  ref: string;
  exif_present: boolean;
  ai_generated_likelihood: number; // 0..1
  manipulation_score: number; // 0..1
  notes: string;
}

export interface PolicyRule {
  condition: Condition;
  allowed_resolutions: string[];
  auto_approve_cap_usd: number;
  customer_pays_return: boolean;
  note: string;
}

export const CUSTOMERS: Record<string, Customer> = {
  C1001: { id: "C1001", name: "Maria Alvarez", account_age_days: 900, lifetime_orders: 41, lifetime_value: 6240, refund_count_30d: 0, refund_count_365d: 2, refund_rate: 0.049, delivered_not_received_claims: 0, prior_abuse_flags: 0 },
  C1002: { id: "C1002", name: "Derek Lin", account_age_days: 210, lifetime_orders: 6, lifetime_value: 540, refund_count_30d: 0, refund_count_365d: 1, refund_rate: 0.167, delivered_not_received_claims: 0, prior_abuse_flags: 0 },
  C1003: { id: "C1003", name: "Priya Nair", account_age_days: 365, lifetime_orders: 12, lifetime_value: 1850, refund_count_30d: 0, refund_count_365d: 1, refund_rate: 0.083, delivered_not_received_claims: 0, prior_abuse_flags: 0 },
  C1004: { id: "C1004", name: "Alex Reed", account_age_days: 150, lifetime_orders: 8, lifetime_value: 720, refund_count_30d: 1, refund_count_365d: 2, refund_rate: 0.25, delivered_not_received_claims: 1, prior_abuse_flags: 0 },
  C1005: { id: "C1005", name: "Jordan Pike", account_age_days: 38, lifetime_orders: 5, lifetime_value: 260, refund_count_30d: 4, refund_count_365d: 5, refund_rate: 0.6, delivered_not_received_claims: 3, prior_abuse_flags: 1 },
  C1006: { id: "C1006", name: "Sam Ortiz", account_age_days: 280, lifetime_orders: 9, lifetime_value: 980, refund_count_30d: 1, refund_count_365d: 2, refund_rate: 0.222, delivered_not_received_claims: 1, prior_abuse_flags: 0 },
};

export const ORDERS: Record<string, Order> = {
  "ORD-5582": { id: "ORD-5582", customer_id: "C1003", item: { sku: "LMP-204", name: "Arc Floor Lamp", category: "lighting", price: 59.99, cogs: 22, weight_class: "oversized" }, order_date: "2026-05-18", carrier_status: "delivered", delivery_date: "2026-05-22", signature_on_delivery: false },
  "ORD-5540": { id: "ORD-5540", customer_id: "C1002", item: { sku: "DEC-882", name: "Wall Clock", category: "decor", price: 28.0, cogs: 9, weight_class: "parcel" }, order_date: "2026-05-12", carrier_status: "lost", delivery_date: null, signature_on_delivery: false },
  "ORD-5611": { id: "ORD-5611", customer_id: "C1004", item: { sku: "RUG-451", name: "8x10 Area Rug", category: "rugs", price: 145.0, cogs: 60, weight_class: "oversized" }, order_date: "2026-05-15", carrier_status: "delivered", delivery_date: "2026-05-20", signature_on_delivery: true },
  "ORD-5630": { id: "ORD-5630", customer_id: "C1006", item: { sku: "SOF-119", name: "Sectional Slipcover", category: "furniture", price: 89.99, cogs: 31, weight_class: "oversized" }, order_date: "2026-05-17", carrier_status: "delivered", delivery_date: "2026-05-21", signature_on_delivery: false },
  "ORD-5655": { id: "ORD-5655", customer_id: "C1005", item: { sku: "NST-330", name: "2-Drawer Nightstand", category: "furniture", price: 119.0, cogs: 48, weight_class: "oversized" }, order_date: "2026-05-19", carrier_status: "delivered", delivery_date: "2026-05-23", signature_on_delivery: false },
  "ORD-5700": { id: "ORD-5700", customer_id: "C1001", item: { sku: "SOF-900", name: "L-Shaped Sectional Sofa", category: "furniture", price: 1299.0, cogs: 540, weight_class: "freight" }, order_date: "2026-05-14", carrier_status: "delivered", delivery_date: "2026-05-24", signature_on_delivery: false },
};

export const EVIDENCE: Record<string, Evidence> = {
  photo_lamp_01: { ref: "photo_lamp_01", exif_present: true, ai_generated_likelihood: 0.04, manipulation_score: 0.05, notes: "Camera EXIF present; lighting/shadows consistent." },
  photo_nightstand_01: { ref: "photo_nightstand_01", exif_present: true, ai_generated_likelihood: 0.07, manipulation_score: 0.06, notes: "Camera EXIF present; damage matches claim." },
  photo_sofa_freight_01: { ref: "photo_sofa_freight_01", exif_present: true, ai_generated_likelihood: 0.05, manipulation_score: 0.08, notes: "Camera EXIF present; freight damage plausible." },
  photo_sofa_ai: { ref: "photo_sofa_ai", exif_present: false, ai_generated_likelihood: 0.88, manipulation_score: 0.72, notes: "No camera EXIF; diffusion-model artifacts and inconsistent shadows detected." },
};

export const POLICY: Record<Condition, PolicyRule> = {
  damaged_on_arrival: { condition: "damaged_on_arrival", allowed_resolutions: ["full_refund", "partial_refund_keep", "return_refund", "replacement", "store_credit"], auto_approve_cap_usd: 200, customer_pays_return: false, note: "Photo evidence required for damage claims." },
  defective: { condition: "defective", allowed_resolutions: ["full_refund", "partial_refund_keep", "return_refund", "replacement", "store_credit"], auto_approve_cap_usd: 200, customer_pays_return: false, note: "Replacement preferred when item is repairable/replaceable." },
  not_as_described: { condition: "not_as_described", allowed_resolutions: ["return_refund", "partial_refund_keep", "store_credit"], auto_approve_cap_usd: 150, customer_pays_return: false, note: "Verify listing vs. delivered item." },
  changed_mind: { condition: "changed_mind", allowed_resolutions: ["return_refund", "store_credit"], auto_approve_cap_usd: 100, customer_pays_return: true, note: "Customer pays return shipping for non-defect returns." },
  never_arrived: { condition: "never_arrived", allowed_resolutions: ["full_refund", "replacement"], auto_approve_cap_usd: 200, customer_pays_return: false, note: "If carrier shows DELIVERED (esp. with signature), do NOT auto-resolve — escalate (possible conflict / porch theft)." },
};

// Return logistics cost by item size. The FinOps punchline: hauling a bulky item
// back often costs MORE than the item — so keep-item resolutions can be cheaper.
export const RETURN_SHIPPING: Record<WeightClass, number> = { parcel: 9, oversized: 85, freight: 180 };

// Partial-refund percentage offered when the customer keeps a flawed item.
export const PARTIAL_RATE: Record<Condition, number> = {
  damaged_on_arrival: 0.4,
  defective: 0.4,
  not_as_described: 0.3,
  changed_mind: 0.25,
  never_arrived: 0.0,
};
