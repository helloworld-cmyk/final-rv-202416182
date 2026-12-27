// Bổ sung: ép lỗi khi hủy/phân bổ lại; lô giao bù của đơn đã quá hạn giao.
import * as L from "./lib.mjs";
import * as F from "./fx.mjs";
const { check, one, lit, sql, short, stock, allocs, moves, orderRow, future } = L;
const { co } = F;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const p = await F.product(), car = await F.carrier();
const boom = async (fn) => {
  sql(`create or replace function ur02_boom() returns trigger language plpgsql as $f$ begin raise exception 'UR02 ép lỗi'; end $f$;
       create trigger ur02_boom before insert on audit_logs for each row execute function ur02_boom();`);
  try { return await fn(); } finally { sql(`drop trigger ur02_boom on audit_logs; drop function ur02_boom();`); }
};
for (const [ac, label, call] of [
  ["AC-14.4", "hủy đơn", (o, a, b) => co.post(`/orders/${o.id}/cancel`, { reason: "UR02" })],
  ["AC-16.3", "phân bổ lại", (o, a, b) => co.post(`/orders/${o.id}/reallocate`, { warehouse_id: b.id, allocation_id: a.id, reason: "UR02" })],
]) {
  const w = await F.warehouse([[p, 10]]), b = await F.warehouse([[p, 10]]);
  const o = await F.confirmed([[p, 4]], w), a = F.lot(o.id);
  const s = L.must(await F.shipment(a.id, car), "ship");
  const r = await boom(() => call(o, a, b));
  const al = allocs(o.id);
  check(ac, `ép lỗi giữa giao dịch khi ${label}: giữ nguyên toàn bộ`, !r.ok && orderRow(o.id).status === "CONFIRMED" && al.length === 1 && al[0].status === "HELD" && F.shipRow(s.id).status === "DRAFT" && same(stock(w.id, p.id), { q: 10, r: 4 }) && same(stock(b.id, p.id), { q: 10, r: 0 }) && moves(o.id).length === 1, { http: r.status, al, ship: F.shipRow(s.id).status, w: stock(w.id, p.id), b: stock(b.id, p.id) });
}
{
  const w = await F.warehouse([[p, 10]]), who = await F.staff(w);
  const due = new Date(Date.now() + 75_000).toISOString();
  const o = await F.confirmed([[p, 5]], w, { expected_delivery_at: due }), a = F.lot(o.id);
  await F.ready(o.id, who);
  const s = L.must(await F.shipment(a.id, car, new Date(Date.now() + 40_000).toISOString()), "ship 1");
  L.must(await F.handover(s.id, a.id), "handover");
  L.must(await F.result(s.id, a.id, [3]), "result");
  L.must(await F.giveBack(who, s.id, a.id, [[2, 0]]), "return");
  console.log("chờ qua hạn giao của đơn...");
  await new Promise((d) => setTimeout(d, Math.max(0, new Date(due) - Date.now()) + 3000));
  const it = one(`select id from order_items where order_id=${lit(o.id)}`).id;
  const r = await co.post(`/reconciliation/orders/${o.id}/supplements`, { warehouse_id: w.id, lines: [{ order_item_id: it, quantity: 2 }], reason: "UR02 giao bù muộn" });
  const sup = allocs(o.id).find((x) => x.origin_allocation_id);
  await F.ready(o.id, who, sup.id);
  const f = await F.shipment(sup.id, car, future(1));
  check("AC-24.2", "đơn đã quá hạn giao: lô bù vẫn đi tiếp được tới vận đơn", r.ok && f.ok, `giữ hàng bù: ${short(r)} | lập vận đơn: ${short(f)} | đang giữ ${stock(w.id, p.id).r}`);
}
L.save("extra");
