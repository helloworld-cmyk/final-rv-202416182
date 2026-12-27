// Dữ liệu dùng chung. Mỗi ca tự tạo kho/đơn riêng để không ảnh hưởng nhau.
import { login, must, data, key, future, sql, one, rows, lit, stock, allocs, PW } from "./lib.mjs";
export const run = Date.now().toString(36).slice(-4);
export const admin = await login("admin");
export const co = await login("coordinator01");
let seq = 0;
const next = () => `${run}-${++seq}`;

export async function product(tag = "p") {
  const code = `ur02-${tag}-${next()}`;
  return must(await co.post("/products", { product_code: code, name: "UR02 " + code, unit: "cai", current_unit_price_vnd: "100000", unit_weight_kg: "0.5" }), "product");
}
export async function warehouse(stocks = []) {
  const code = `ur02-w-${next()}`;
  const w = must(await co.post("/warehouses", { warehouse_code: code, name: "UR02 " + code, address: "Kho thử UR02" }), "warehouse");
  for (const [p, q] of stocks) must(await co.put(`/warehouses/${w.id}/inventory/${p.id}`, { quantity: q, expected_version: 0, reason: "UR02 nạp tồn" }), "stock");
  return w;
}
export async function carrier(active = true) {
  const code = `UR02-C-${next()}`.toUpperCase();
  let c = must(await admin.post("/admin/carriers", { code, name: "UR02 đối tác " + code }), "carrier");
  if (!active) c = must(await admin.patch(`/admin/carriers/${c.id}`, { active: false, expected_version: c.version }), "carrier off");
  return c;
}
export async function staff(wh) {
  const username = `ur02staff-${next()}`;
  const u = must(await admin.post("/admin/users", { username, password: PW, role: "WAREHOUSE_STAFF", full_name: "UR02 " + username }), "staff");
  if (wh) must(await co.patch(`/fulfillment/staff/${u.id}`, { warehouse_id: wh.id }), "assign staff");
  const client = await login(username);
  return { ...u, client };
}
export async function draft(lines, extra = {}) {
  const code = `ur02-dh-${next()}`;
  const o = must(await co.post("/orders", {
    order_code: code, recipient_name: "Người nhận thử", delivery_address: "Địa chỉ thử UR02", recipient_phone: "0900000000",
    expected_delivery_at: future(72), items: lines.map(([p, q]) => ({ product_id: p.id, quantity: q, unit_price_vnd: "100000" })), ...extra,
  }), "order");
  return o;
}
export const get = async (id) => must(await co.get(`/orders/${id}`), "get order");
export async function confirmed(lines, wh, extra) {
  const o = await draft(lines, extra);
  must(await co.post(`/orders/${o.id}/confirm`, { warehouse_id: wh.id }), "confirm");
  return o;
}
export const lot = (orderId) => allocs(orderId).find((a) => a.status === "HELD");
export async function assign(orderId, who, allocId) {
  const a = allocs(orderId).find((x) => (allocId ? x.id === allocId : x.status === "HELD"));
  must(await co.patch(`/fulfillment/tasks/${a.task_id}`, { action: "assign", assignee_id: who.id }), "assign task");
  return a.task_id;
}
export async function ready(orderId, who, allocId) {
  const t = await assign(orderId, who, allocId);
  must(await who.client.patch(`/fulfillment/tasks/${t}`, { action: "start" }), "start");
  must(await who.client.patch(`/fulfillment/tasks/${t}`, { action: "ready" }), "ready");
  return t;
}
export async function shipment(allocId, car, due = future(24)) {
  return co.post("/carrier-demo/shipments", { allocation_id: allocId, carrier_id: car.id, handover_due_at: due }, key());
}
export const shipRow = (id) => one(`select id, status::text, version, carrier_id, tracking_code from carrier_shipments where id=${lit(id)}`);
export const items = (allocId) => rows(`select ai.id, ai.quantity::int quantity, ai.order_item_id, oi.product_id from allocation_items ai join order_items oi on oi.id=ai.order_item_id where ai.allocation_id=${lit(allocId)} order by ai.created_at, ai.id`);
export async function handover(shipId, allocId, { lines, version } = {}) {
  return co.post(`/carrier-demo/shipments/${shipId}/handover`, {
    expected_version: version ?? shipRow(shipId).version,
    lines: lines ?? items(allocId).map((i) => ({ allocation_item_id: i.id, actual_quantity: i.quantity })),
    evidence: "UR02-BB-GIAO",
  });
}
// đơn đã bàn giao: xác nhận -> phân công -> READY -> vận đơn -> bàn giao
export async function handedOver(lines, wh, who, car) {
  const o = await confirmed(lines, wh);
  const a = lot(o.id);
  await ready(o.id, who);
  const s = must(await shipment(a.id, car), "shipment");
  must(await handover(s.id, a.id), "handover");
  return { o, alloc: a, ship: s };
}
export async function result(shipId, allocId, delivered) {
  const its = items(allocId);
  return co.post(`/reconciliation/shipments/${shipId}/results`, {
    lines: its.map((i, n) => ({ allocation_item_id: i.id, delivered_quantity: delivered[n], ...(delivered[n] < i.quantity ? { reason: "UR02 khách không nhận" } : {}) })),
  }, key());
}
export const attempt = (shipId) => one(`select id from delivery_attempts where carrier_shipment_id=${lit(shipId)}`);
export async function giveBack(who, shipId, allocId, goods, k = key()) {
  const its = items(allocId);
  return who.client.post("/reconciliation/returns", {
    delivery_attempt_id: attempt(shipId).id,
    lines: its.map((i, n) => ({ allocation_item_id: i.id, eligible_quantity: goods[n][0], damaged_quantity: goods[n][1], ...(goods[n][1] ? { damage_reason: "UR02 vỡ" } : {}) })),
  }, k);
}
