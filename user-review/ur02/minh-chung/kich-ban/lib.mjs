// Chạy AC trên bản riêng (API 23000, DB ur02-postgres). Mật khẩu đọc từ ./env, không đưa vào repo.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const dir = new URL(".", import.meta.url).pathname;
export const env = Object.fromEntries(
  readFileSync(dir + "env", "utf8").split("\n").filter(Boolean).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
);
export const PW = env.FULFILLOPS_DEMO_PASSWORD;
const API = "http://127.0.0.1:23000/api";
const ORIGIN = "http://localhost:25173";

export class Client {
  constructor(name) { this.name = name; this.jar = {}; }
  cookie() { return Object.entries(this.jar).map(([k, v]) => `${k}=${v}`).join("; "); }
  async call(method, path, body, headers = {}) {
    const h = { Origin: ORIGIN, Cookie: this.cookie(), ...headers };
    if (this.jar.fulfillops_csrf) h["X-CSRF-Token"] = this.jar.fulfillops_csrf;
    if (body !== undefined) h["Content-Type"] = "application/json";
    const r = await fetch(API + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of r.headers.getSetCookie()) {
      const [kv] = c.split(";");
      this.jar[kv.slice(0, kv.indexOf("="))] = kv.slice(kv.indexOf("=") + 1);
    }
    const text = await r.text();
    let json; try { json = JSON.parse(text); } catch { json = text; }
    return { status: r.status, body: json, ok: r.ok, code: json?.error?.code ?? json?.code, message: json?.error?.message ?? json?.message };
  }
  get(p, h) { return this.call("GET", p, undefined, h); }
  post(p, b, h) { return this.call("POST", p, b ?? {}, h); }
  patch(p, b, h) { return this.call("PATCH", p, b, h); }
  put(p, b, h) { return this.call("PUT", p, b, h); }
}
export async function login(username, password = PW) {
  const c = new Client(username);
  const r = await c.post("/auth/login", { username, password });
  if (!r.ok) throw new Error(`login ${username}: ${r.status} ${JSON.stringify(r.body)}`);
  return c;
}
export const data = (r) => r.body?.data ?? r.body;
export function must(r, what) {
  if (!r.ok) throw new Error(`${what}: HTTP ${r.status} ${JSON.stringify(r.body).slice(0, 400)}`);
  return data(r);
}
export const key = () => ({ "Idempotency-Key": "ur02-" + randomUUID() });
export const future = (h) => new Date(Date.now() + h * 3600_000).toISOString();

export function sql(q) {
  return execFileSync("docker", ["exec", "-i", "ur02-postgres", "psql", "-U", "fulfillops", "-d", "fulfillops", "-v", "ON_ERROR_STOP=1", "-At"], { input: q, encoding: "utf8" }).trim();
}
export const rows = (q) => JSON.parse(sql(`select coalesce(json_agg(rr), '[]') from (${q}) rr;`));
export const one = (q) => rows(q)[0];
export const lit = (s) => "'" + String(s).replaceAll("'", "''") + "'";

export const stock = (w, p) => one(`select quantity::int q, reserved_quantity::int r from inventories where warehouse_id=${lit(w)} and product_id=${lit(p)}`);
export const orderRow = (id) => one(`select status::text, version, order_total_vnd::int total, recipient_phone, delivery_address, recipient_name, closed_short_at, cancel_reason from orders where id=${lit(id)}`);
export const allocs = (orderId) => rows(`select a.id, a.status::text, a.warehouse_id, a.origin_allocation_id, t.status::text task, t.id task_id, t.assignee_id, t.version task_version from allocations a left join warehouse_tasks t on t.allocation_id=a.id where a.order_id=${lit(orderId)} order by a.created_at, a.generation`);
export const moves = (orderId) => rows(`select m.movement_type::text t, m.delta_on_hand::int q, m.delta_reserved::int r, m.warehouse_id w from inventory_movements m where m.reference_id=${lit(orderId)} or m.reference_id in (select id from allocations where order_id=${lit(orderId)}) or m.reference_id in (select id from carrier_shipments where allocation_id in (select id from allocations where order_id=${lit(orderId)})) or m.reference_id in (select r.id from return_receipts r join allocations a on a.id=r.allocation_id where a.order_id=${lit(orderId)}) order by m.created_at`);
export const audits = (entityId) => rows(`select action, reason, before_state, after_state from audit_logs where entity_id=${lit(entityId)} order by created_at`);

// ---- ghi kết quả
export const results = [];
export function check(ac, name, pass, detail = "") {
  results.push({ ac, name, pass: !!pass, detail: typeof detail === "string" ? detail : JSON.stringify(detail) });
  console.log(`${pass ? "ok  " : "FAIL"} ${ac} | ${name}${pass ? "" : " | " + (typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 500)}`);
}
export function save(name) { writeFileSync(dir + "out/" + name + ".json", JSON.stringify(results, null, 1)); }
export const short = (r) => `${r.status}${r.code ? " " + r.code : ""}${r.message ? " “" + r.message + "”" : ""}`;
