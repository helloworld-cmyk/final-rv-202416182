// AC-22.1 .. AC-25.3
import * as L from "./lib.mjs";
import * as F from "./fx.mjs";
const { check, rows, one, lit, sql, short, stock, allocs, moves, audits, orderRow, key } = L;
const { co, admin } = F;
const block = async (ac, fn) => { try { await fn(); } catch (e) { check(ac, "ca bị lỗi khi chạy", false, String(e.message ?? e).slice(0, 400)); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const recon = async (id) => L.must(await co.get(`/reconciliation/orders/${id}`), "recon");
const item = async (id) => (await recon(id)).items[0];
const attempts = (shipId) => rows(`select id from delivery_attempts where carrier_shipment_id=${lit(shipId)}`);
const receipts = (allocId) => rows(`select r.id from return_receipts r where r.allocation_id=${lit(allocId)}`);
const outcomes = (shipId) => rows(`select l.outcome::text o, l.delivered_quantity::int q from delivery_result_lines l join delivery_attempts a on a.id=l.attempt_id where a.carrier_shipment_id=${lit(shipId)} order by l.delivered_quantity desc`);
const oitem = (orderId) => one(`select id from order_items where order_id=${lit(orderId)}`).id;
const supplement = (orderId, wh, qty) => co.post(`/reconciliation/orders/${orderId}/supplements`, { warehouse_id: wh.id, lines: [{ order_item_id: oitem(orderId), quantity: qty }], reason: "UR02 giao bù" });
const closeShort = (orderId, losses, reason = "UR02 khách dừng nhận") => co.post(`/reconciliation/orders/${orderId}/close-short`, { reason, ...(losses ? { losses } : {}) });

const p = await F.product(), car = await F.carrier();
// một đơn đã có kết quả giao; delivered = số khách nhận
const delivered = async (qty, got, stockQty = 30) => {
  const w = await F.warehouse([[p, stockQty]]), who = await F.staff(w);
  const h = await F.handedOver([[p, qty]], w, who, car);
  const r = L.must(await F.result(h.ship.id, h.alloc.id, [got]), "result");
  return { ...h, w, who, r };
};
const finish = async (orderId, who, allocId, got) => {
  await F.ready(orderId, who, allocId);
  const s = L.must(await F.shipment(allocId, car), "ship");
  L.must(await F.handover(s.id, allocId), "handover");
  L.must(await F.result(s.id, allocId, [got]), "result");
  return s;
};

await block("AC-22.1", async () => {
  const c = await F.carrier();
  const w = await F.warehouse([[p, 30]]), who = await F.staff(w);
  const cases = [["một phần", 3, "PARTIAL"], ["đủ", 5, "DELIVERED|FULL"], ["không giao được", 0, "FAILED"]];
  const hs = [];
  for (const _ of cases) hs.push(await F.handedOver([[p, 5]], w, who, c));
  const v = one(`select version from carriers where id=${lit(c.id)}`).version;
  L.must(await admin.patch(`/admin/carriers/${c.id}`, { active: false, expected_version: v }), "off");
  for (let i = 0; i < 3; i++) {
    const [label, got, want] = cases[i], h = hs[i];
    const r = await F.result(h.ship.id, h.alloc.id, [got]);
    check("AC-22.1", `ghi kết quả ${label} (${got}/5) dù đối tác đã ngừng sau bàn giao`, r.ok && new RegExp(`^(${want})$`).test(L.data(r).outcome) && outcomes(h.ship.id)[0]?.q === got && audits(h.ship.id).concat(audits(h.alloc.id)).some((a) => /RESULT|DELIVER/i.test(a.action)), { http: short(r), outcome: L.data(r).outcome });
  }
  const h = await F.handedOver([[p, 2]], w, who, car);
  for (const [name, client] of [["quản trị", admin], ["nhân viên kho", who.client]]) {
    const r = await client.post(`/reconciliation/shipments/${h.ship.id}/results`, { lines: [{ allocation_item_id: F.items(h.alloc.id)[0].id, delivered_quantity: 2 }] }, key());
    check("AC-22.1", `${name} không ghi được kết quả`, r.status === 403 && attempts(h.ship.id).length === 0, short(r));
  }
});

await block("AC-22.2", async () => {
  const q = [await F.product(), await F.product(), await F.product()];
  const w = await F.warehouse(q.map((x) => [x, 5])), who = await F.staff(w);
  const h = await F.handedOver(q.map((x) => [x, 1]), w, who, car);
  const r = await F.result(h.ship.id, h.alloc.id, [1, 0, 0]);
  check("AC-22.2", "3 dòng mỗi dòng 1, giao 1 bỏ 2: PARTIAL", r.ok && L.data(r).outcome === "PARTIAL", { http: short(r), outcome: L.data(r).outcome, lines: L.data(r).lines?.map((l) => l.outcome) });
});

await block("AC-22.3", async () => {
  const w = await F.warehouse([[p, 40]]), who = await F.staff(w);
  const o = await F.confirmed([[p, 4]], w), a = F.lot(o.id);
  await F.ready(o.id, who);
  const s = L.must(await F.shipment(a.id, car), "ship");
  let r = await F.result(s.id, a.id, [4]);
  check("AC-22.3", "vận đơn chưa bàn giao bị từ chối", !r.ok && attempts(s.id).length === 0, short(r));
  L.must(await F.handover(s.id, a.id), "handover");
  for (const [name, n] of [["vượt lượng bàn giao", 5], ["số âm", -1]]) {
    r = await F.result(s.id, a.id, [n]);
    check("AC-22.3", `${name} bị từ chối`, !r.ok && attempts(s.id).length === 0, short(r));
  }
  L.must(await F.result(s.id, a.id, [2]), "result");
  r = await F.result(s.id, a.id, [4]);
  check("AC-22.3", "kết quả cuối lần hai bị từ chối", !r.ok && attempts(s.id).length === 1 && outcomes(s.id)[0].q === 2, short(r));
  let good = 0; const notes = [];
  for (let i = 0; i < 4; i++) {
    const h = await F.handedOver([[p, 1]], w, who, car);
    const line = F.items(h.alloc.id)[0].id;
    const res = await Promise.all([1, 0, 1].map((n) => co.post(`/reconciliation/shipments/${h.ship.id}/results`, { lines: [{ allocation_item_id: line, delivered_quantity: n, ...(n ? {} : { reason: "UR02" }) }] }, key())));
    if (res.filter((x) => x.ok).length === 1 && attempts(h.ship.id).length === 1) good++; else notes.push(res.map(short));
  }
  check("AC-22.3", "4 vòng 3 lệnh ghi kết quả song song: chỉ một kết quả", good === 4, { good, notes });
});

await block("AC-22.4", async () => {
  for (const [label, got] of [["PARTIAL", 2], ["FAILED", 0]]) {
    const w = await F.warehouse([[p, 10]]), who = await F.staff(w);
    const h = await F.handedOver([[p, 5]], w, who, car);
    const before = stock(w.id, p.id);
    L.must(await F.result(h.ship.id, h.alloc.id, [got]), "result");
    check("AC-22.4", `${label}: không tự cộng tồn, không tự tạo phiếu nhận hoàn`, same(stock(w.id, p.id), before) && receipts(h.alloc.id).length === 0 && !moves(h.o.id).some((m) => m.t === "RETURN"), { before, now: stock(w.id, p.id) });
  }
});

await block("AC-23.1", async () => {
  const q = await F.product();
  const c = await F.carrier();
  const w = await F.warehouse([[q, 10]]), who = await F.staff(w);
  const h = await F.handedOver([[q, 5]], w, who, c);
  L.must(await F.result(h.ship.id, h.alloc.id, [2]), "result");
  L.must(await co.patch(`/warehouses/${w.id}`, { active: false, acknowledge_warnings: true }), "wh off");
  L.must(await co.patch(`/products/${q.id}`, { active: false, acknowledge_warnings: true }), "prod off");
  L.must(await admin.patch(`/admin/carriers/${c.id}`, { active: false, expected_version: one(`select version from carriers where id=${lit(c.id)}`).version }), "car off");
  const e = await who.client.get("/reconciliation/returns/eligible");
  check("AC-23.1", "nhân viên kho gốc tra cứu được hàng cần nhận", e.ok && JSON.stringify(L.data(e)).includes(h.alloc.id), short(e));
  const id = attempts(h.ship.id)[0].id, line = F.items(h.alloc.id)[0].id;
  let r = await who.client.post("/reconciliation/returns", { delivery_attempt_id: id, lines: [{ allocation_item_id: line, eligible_quantity: 0, damaged_quantity: 1 }] }, key());
  check("AC-23.1", "hàng hỏng thiếu lý do bị từ chối", !r.ok && receipts(h.alloc.id).length === 0, short(r));
  r = await F.giveBack(who, h.ship.id, h.alloc.id, [[1, 0]]);
  const r2 = await F.giveBack(who, h.ship.id, h.alloc.id, [[1, 1]]);
  check("AC-23.1", "nhận hai đợt, phân loại tốt/hỏng, kho, sản phẩm, đối tác đều đã ngừng", r.ok && r2.ok && receipts(h.alloc.id).length === 2, [short(r), short(r2)]);
});

await block("AC-23.2", async () => {
  const h = await delivered(6, 2, 10);
  const before = stock(h.w.id, p.id), outBefore = outcomes(h.ship.id);
  L.must(await F.giveBack(h.who, h.ship.id, h.alloc.id, [[3, 1]]), "return");
  const after = stock(h.w.id, p.id), m = moves(h.o.id).filter((x) => x.t === "RETURN");
  check("AC-23.2", "chỉ hàng tốt (3) cộng vào tồn và ghi RETURN; hàng hỏng (1) không cộng", after.q === before.q + 3 && m.length === 1 && m[0].q === 3, { before, after, m });
  check("AC-23.2", "lượng giữ và số khách đã nhận giữ nguyên", after.r === before.r && same(outcomes(h.ship.id), outBefore), { before, after });
});

await block("AC-23.3", async () => {
  const h = await delivered(5, 2);
  const otherW = await F.warehouse([[p, 1]]), other = await F.staff(otherW);
  let before = stock(h.w.id, p.id);
  let r = await F.giveBack(other, h.ship.id, h.alloc.id, [[1, 0]]);
  check("AC-23.3", "nhân viên kho khác bị từ chối", !r.ok && same(stock(h.w.id, p.id), before), short(r));
  r = await other.client.post("/control/returns", { allocation_id: h.alloc.id, reason: "UR02", lines: [{ allocation_item_id: F.items(h.alloc.id)[0].id, quantity: 1 }] }, key());
  check("AC-23.3", "đường API cũ /control/returns cũng từ chối kho khác", !r.ok && same(stock(h.w.id, p.id), before), short(r));
  r = await F.giveBack(h.who, h.ship.id, h.alloc.id, [[4, 0]]);
  check("AC-23.3", "vượt số còn ngoài kho (4 > 3) bị từ chối", !r.ok && same(stock(h.w.id, p.id), before), short(r));
  const k = key();
  const a = await F.giveBack(h.who, h.ship.id, h.alloc.id, [[1, 0]], k), b = await F.giveBack(h.who, h.ship.id, h.alloc.id, [[1, 0]], k);
  check("AC-23.3", "gửi lại cùng Idempotency-Key không cộng hai lần", a.ok && b.ok && stock(h.w.id, p.id).q === before.q + 1 && receipts(h.alloc.id).length === 1, [short(a), short(b)]);
  let good = 0; const notes = [];
  for (let i = 0; i < 4; i++) {
    const x = await delivered(3, 0, 10);
    before = stock(x.w.id, p.id);
    const res = await Promise.all([1, 2, 3].map(() => F.giveBack(x.who, x.ship.id, x.alloc.id, [[3, 0]])));
    if (res.filter((y) => y.ok).length === 1 && stock(x.w.id, p.id).q === before.q + 3) good++; else notes.push({ res: res.map(short), now: stock(x.w.id, p.id) });
  }
  check("AC-23.3", "4 vòng 3 phiếu song song cho cùng hàng: chỉ cộng một lần", good === 4, { good, notes });
});

await block("AC-24.1", async () => {
  const h = await delivered(10, 7);
  const see = async () => { const i = await item(h.o.id); return [i.missing_quantity, i.supplemental_in_process_quantity, i.supplemental_available_quantity]; };
  const trail = [["sau kết quả 7/10", await see()]];
  L.must(await F.giveBack(h.who, h.ship.id, h.alloc.id, [[3, 0]]), "return");
  L.must(await supplement(h.o.id, h.w, 2), "supplement");
  const sup = allocs(h.o.id).find((x) => x.origin_allocation_id);
  trail.push(["lô bù đang giữ", await see()]);
  await F.ready(h.o.id, h.who, sup.id);
  trail.push(["lô bù READY", await see()]);
  const s = L.must(await F.shipment(sup.id, car), "ship");
  trail.push(["có vận đơn", await see()]);
  L.must(await F.handover(s.id, sup.id), "handover");
  trail.push(["đang giao", await see()]);
  L.must(await F.result(s.id, sup.id, [1]), "result");
  trail.push(["lô bù giao 1/2", await see()]);
  const want = [[3, 0, 3], [3, 2, 1], [3, 2, 1], [3, 2, 1], [3, 2, 1], [2, 0, 2]];
  check("AC-24.1", "thiếu / đang xử lý / còn được bù đúng ở mọi mốc, mỗi lô tính một lần", trail.every(([, v], i) => same(v, want[i])), trail);
});

await block("AC-24.2", async () => {
  const h = await delivered(5, 2, 10);
  const other = await F.warehouse([[p, 20]]);
  let r = await supplement(h.o.id, h.w, 3);
  check("AC-24.2", "chưa nhận đủ hàng hoàn thì chưa cho bù", !r.ok && allocs(h.o.id).length === 1, short(r));
  L.must(await F.giveBack(h.who, h.ship.id, h.alloc.id, [[3, 0]]), "return");
  r = await supplement(h.o.id, other, 3);
  check("AC-24.2", "kho khác kho gốc bị từ chối", !r.ok && allocs(h.o.id).length === 1, short(r));
  L.must(await co.put(`/warehouses/${h.w.id}/inventory/${p.id}`, { quantity: 2, expected_version: one(`select version from inventories where warehouse_id=${lit(h.w.id)} and product_id=${lit(p.id)}`).version, reason: "UR02 giảm tồn" }), "adjust");
  r = await supplement(h.o.id, h.w, 3);
  check("AC-24.2", "kho gốc không đủ tồn khả dụng bị từ chối", !r.ok && allocs(h.o.id).length === 1 && stock(h.w.id, p.id).r === 0, short(r));
  L.must(await co.put(`/warehouses/${h.w.id}/inventory/${p.id}`, { quantity: 10, expected_version: one(`select version from inventories where warehouse_id=${lit(h.w.id)} and product_id=${lit(p.id)}`).version, reason: "UR02 nạp lại" }), "adjust");
  r = await supplement(h.o.id, h.w, 3);
  const sup = allocs(h.o.id).find((x) => x.origin_allocation_id);
  check("AC-24.2", "đủ điều kiện: giữ hàng tại kho gốc, có lô và nhiệm vụ", r.ok && sup?.warehouse_id === h.w.id && !!sup.task_id && stock(h.w.id, p.id).r === 3, short(r));
  await finish(h.o.id, h.who, sup.id, 3);
  const g = await recon(h.o.id);
  check("AC-24.2", "lô bù đi hết soạn → vận đơn → bàn giao → kết quả, đơn thành DELIVERED", g.fulfillment_outcome === "DELIVERED" && g.items[0].missing_quantity === 0 && same(stock(h.w.id, p.id), { q: 7, r: 0 }), { outcome: g.fulfillment_outcome, s: stock(h.w.id, p.id) });
});

await block("AC-24.3", async () => {
  const h = await delivered(5, 2);
  check("AC-24.3", "không tự tạo lô bù sau kết quả thiếu", allocs(h.o.id).length === 1);
  L.must(await F.giveBack(h.who, h.ship.id, h.alloc.id, [[3, 0]]), "return");
  let r = await supplement(h.o.id, h.w, 4);
  check("AC-24.3", "vượt phần còn thiếu (4 > 3) bị từ chối", !r.ok && allocs(h.o.id).length === 1, short(r));
  let good = 0; const notes = [];
  for (let i = 0; i < 4; i++) {
    const x = await delivered(5, 2);
    L.must(await F.giveBack(x.who, x.ship.id, x.alloc.id, [[3, 0]]), "return");
    const res = await Promise.all([1, 2, 3].map(() => supplement(x.o.id, x.w, 2)));
    const it = await item(x.o.id);
    if (res.filter((y) => y.ok).length === 1 && it.supplemental_in_process_quantity === 2 && stock(x.w.id, p.id).r === 2) good++; else notes.push({ res: res.map(short), it });
  }
  check("AC-24.3", "4 vòng 3 lệnh bù song song: tổng giao + đang xử lý không vượt số đặt", good === 4, { good, notes });
  L.must(await closeShort(h.o.id), "close");
  r = await supplement(h.o.id, h.w, 1);
  check("AC-24.3", "đơn đã đóng thì không bù được", !r.ok && allocs(h.o.id).length === 1, short(r));
});

await block("AC-25.1", async () => {
  const w = await F.warehouse([[p, 30]]), who = await F.staff(w);
  const h = await F.handedOver([[p, 5]], w, who, car);
  const still = async () => (await recon(h.o.id)).fulfillment_outcome === "OPEN";
  let r = await closeShort(h.o.id);
  check("AC-25.1", "chưa có kết quả giao thì không đóng", !r.ok && (await still()), short(r));
  L.must(await F.result(h.ship.id, h.alloc.id, [2]), "result");
  const line = F.items(h.alloc.id)[0].id;
  const loss = (extra) => [{ allocation_item_id: line, quantity: 3, reason: "UR02 thất lạc", evidence: "UR02-CHUNG-CU", ...extra }];
  r = await closeShort(h.o.id);
  check("AC-25.1", "còn hàng ngoài kho mà không khai mất thì không đóng", !r.ok && (await still()), short(r));
  for (const [name, extra] of [["sai số lượng (2 thay vì 3)", { quantity: 2 }], ["vượt số lượng (4)", { quantity: 4 }], ["thiếu lý do", { reason: "" }], ["thiếu chứng cứ", { evidence: "" }]]) {
    r = await closeShort(h.o.id, loss(extra));
    check("AC-25.1", `khai mất ${name} bị từ chối`, !r.ok && (await still()), short(r));
  }
  r = await closeShort(h.o.id, loss(), "");
  check("AC-25.1", "không nêu lý do đóng bị từ chối", !r.ok && (await still()), short(r));
  const x = await delivered(5, 2);
  L.must(await F.giveBack(x.who, x.ship.id, x.alloc.id, [[3, 0]]), "return");
  L.must(await supplement(x.o.id, x.w, 3), "supplement");
  r = await closeShort(x.o.id);
  check("AC-25.1", "còn lô bù đang xử lý thì không đóng", !r.ok && (await recon(x.o.id)).fulfillment_outcome === "OPEN", short(r));
  const full = await delivered(2, 2);
  r = await closeShort(full.o.id);
  check("AC-25.1", "đơn đã giao đủ thì không đóng thiếu", !r.ok, short(r));
  const before = stock(w.id, p.id);
  r = await closeShort(h.o.id, loss());
  check("AC-25.1", "khai mất đúng lô, đúng 3, có lý do và chứng cứ: đóng được, hàng mất không vào kho", r.ok && same(stock(w.id, p.id), before), { http: short(r), before, now: stock(w.id, p.id) });
});

await block("AC-25.2", async () => {
  const h = await delivered(5, 2);
  const line = F.items(h.alloc.id)[0].id;
  L.must(await F.giveBack(h.who, h.ship.id, h.alloc.id, [[1, 0]]), "return");
  const before = stock(h.w.id, p.id), got = outcomes(h.ship.id);
  L.must(await closeShort(h.o.id, [{ allocation_item_id: line, quantity: 2, reason: "UR02 thất lạc", evidence: "UR02-CC-252" }]), "close");
  const g = await recon(h.o.id);
  check("AC-25.2", "trạng thái CLOSED_SHORT (khác CANCELLED, DELIVERED)", g.fulfillment_outcome === "CLOSED_SHORT" && g.order_status !== "CANCELLED" && !!g.closed_short_at, { outcome: g.fulfillment_outcome, status: g.order_status });
  const a = audits(h.o.id).find((x) => /SHORT/i.test(x.action));
  const blob = JSON.stringify(a ?? {});
  check("AC-25.2", "AuditLog lưu số thiếu, lý do, chứng cứ", !!a && blob.includes("UR02 khách dừng nhận") && blob.includes("UR02-CC-252") && /missing|short|quantity/i.test(blob), a);
  check("AC-25.2", "số đã giao và tồn kho không đổi", same(stock(h.w.id, p.id), before) && same(outcomes(h.ship.id), got) && g.items[0].delivered_quantity === 2);
  const r = await supplement(h.o.id, h.w, 1);
  check("AC-25.2", "chặn giao bù sau khi đóng", !r.ok, short(r));
});

await block("AC-25.3", async () => {
  // Dữ liệu lịch sử (kiểu TC-055): đơn đã giao đủ nhờ lô bù nhưng lô đầu còn 1 hàng chưa nhận hoàn.
  // Luồng hiện hành không tạo ra được tình huống này, nên dựng bằng cách xóa phiếu nhận trong DB thử.
  const h = await delivered(5, 4, 20);
  L.must(await F.giveBack(h.who, h.ship.id, h.alloc.id, [[1, 0]]), "return");
  L.must(await supplement(h.o.id, h.w, 1), "supplement");
  const sup = allocs(h.o.id).find((x) => x.origin_allocation_id);
  await finish(h.o.id, h.who, sup.id, 1);
  let g = await recon(h.o.id);
  check("AC-25.3", "khách nhận đủ: DELIVERED, khác đóng thiếu", g.fulfillment_outcome === "DELIVERED" && !g.closed_short_at, g.fulfillment_outcome);
  sql(`set session_replication_role = replica;
       delete from return_receipt_lines where receipt_id in (select id from return_receipts where allocation_id=${lit(h.alloc.id)});
       delete from return_receipts where allocation_id=${lit(h.alloc.id)};
       update inventories set quantity = quantity - 1 where warehouse_id=${lit(h.w.id)} and product_id=${lit(p.id)};`);
  const before = stock(h.w.id, p.id);
  const e = await h.who.client.get("/reconciliation/returns/eligible");
  const r = await F.giveBack(h.who, h.ship.id, h.alloc.id, [[1, 0]]);
  for (const ac of ["AC-25.3", "AC-23.3"]) check(ac, "đơn đã DELIVERED vẫn nhận hoàn được hàng của lô cũ (dữ liệu dựng)", JSON.stringify(L.data(e)).includes(h.alloc.id) && r.ok && stock(h.w.id, p.id).q === before.q + 1, { http: short(r) });
});

L.save("pbi08");
console.log("tổng:", L.results.length, "lỗi:", L.results.filter((x) => !x.pass).length);
