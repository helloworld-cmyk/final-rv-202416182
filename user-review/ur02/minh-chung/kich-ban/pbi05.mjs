// AC-14.1 .. AC-16.4
import * as L from "./lib.mjs";
import * as F from "./fx.mjs";
const { check, rows, one, lit, sql, short, stock, allocs, moves, audits, orderRow } = L;
const { co, admin } = F;
const block = async (ac, fn) => { try { await fn(); } catch (e) { check(ac, "ca bị lỗi khi chạy", false, String(e.message ?? e).slice(0, 400)); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const p1 = await F.product(), p2 = await F.product();
const car = await F.carrier();
const home = await F.warehouse([[p1, 500], [p2, 500]]);
const picker = await F.staff(home);

await block("AC-14.1", async () => {
  const o = await F.draft([[p1, 2]]);
  const r = await co.patch(`/orders/${o.id}`, { expected_version: o.version, reason: "UR02 sửa nháp", recipient_name: "Tên đã sửa", expected_delivery_at: L.future(96),
    items: [{ product_id: p1.id, quantity: 5, unit_price_vnd: "120000" }, { product_id: p2.id, quantity: 1, unit_price_vnd: "50000" }] });
  check("AC-14.1", "sửa thông tin, dòng hàng, số lượng, đơn giá của đơn DRAFT", r.ok, short(r));
  const row = orderRow(o.id);
  const its = rows(`select product_id, quantity::int q, unit_price_vnd_snapshot::int price from order_items where order_id=${lit(o.id)} order by quantity desc`);
  check("AC-14.1", "tổng tiền và dòng hàng đúng", row.total === 650000 && its.length === 2 && its[0].q === 5 && its[0].price === 120000 && row.recipient_name === "Tên đã sửa", { row, its });
  check("AC-14.1", "không phát sinh giữ tồn", stock(home.id, p1.id).r === 0 && allocs(o.id).length === 0 && moves(o.id).length === 0, { s: stock(home.id, p1.id), a: allocs(o.id) });
});

await block("AC-14.2", async () => {
  const w = await F.warehouse([[p1, 10]]);
  const o = await F.draft([[p1, 4]]);
  for (const [table, cond] of [["audit_logs", `NEW.entity_id = ${lit(o.id)}`], ["warehouse_tasks", "true"]]) {
    sql(`create or replace function ur02_boom() returns trigger language plpgsql as $$ begin if ${cond.replaceAll("$$", "")} then raise exception 'UR02 ép lỗi'; end if; return NEW; end $$;
         create trigger ur02_boom before insert on ${table} for each row execute function ur02_boom();`);
    let r;
    try { r = await co.post(`/orders/${o.id}/confirm`, { warehouse_id: w.id }); }
    finally { sql(`drop trigger ur02_boom on ${table}; drop function ur02_boom();`); }
    const st = stock(w.id, p1.id), row = orderRow(o.id);
    check("AC-14.2", `ép lỗi khi ghi ${table}: rollback hết, đơn còn DRAFT`, !r.ok && row.status === "DRAFT" && st.r === 0 && st.q === 10 && allocs(o.id).length === 0 && moves(o.id).length === 0, { http: r.status, row: row.status, st, a: allocs(o.id).length });
  }
  const r = await co.post(`/orders/${o.id}/confirm`, { warehouse_id: w.id });
  const a = allocs(o.id), m = moves(o.id), au = audits(o.id).map((x) => x.action);
  check("AC-14.2", "xác nhận: CONFIRMED + 1 lô HELD + 1 nhiệm vụ", r.ok && orderRow(o.id).status === "CONFIRMED" && a.length === 1 && a[0].status === "HELD" && !!a[0].task_id, { http: short(r), a });
  check("AC-14.2", "ghi RESERVE và AuditLog, chưa trừ tồn", m.some((x) => x.t === "RESERVE" && x.r === 4 && x.q === 0) && au.some((x) => /CONFIRM/i.test(x)) && same(stock(w.id, p1.id), { q: 10, r: 4 }), { m, au, s: stock(w.id, p1.id) });
});

await block("AC-14.3", async () => {
  const w = await F.warehouse([[p1, 10], [p2, 10]]);
  const o = await F.confirmed([[p1, 2]], w);
  const a = F.lot(o.id);
  const s = L.must(await F.shipment(a.id, car), "shipment");
  const before = orderRow(o.id);
  const v = () => orderRow(o.id).version;
  for (const [name, body] of [["tên người nhận", { recipient_name: "Người khác" }], ["hạn giao", { expected_delivery_at: L.future(200) }],
    ["số lượng", { items: [{ product_id: p1.id, quantity: 3, unit_price_vnd: "100000" }] }], ["sản phẩm", { items: [{ product_id: p2.id, quantity: 2, unit_price_vnd: "100000" }] }],
    ["đơn giá", { items: [{ product_id: p1.id, quantity: 2, unit_price_vnd: "1" }] }]]) {
    const r = await co.patch(`/orders/${o.id}`, { expected_version: v(), reason: "UR02 thử sửa trường khóa", ...body });
    const now = orderRow(o.id);
    check("AC-14.3", `từ chối sửa ${name} sau xác nhận`, !r.ok && now.recipient_name === before.recipient_name && now.total === before.total, short(r));
  }
  const sv = F.shipRow(s.id).version, ov = v();
  let r = await co.patch(`/orders/${o.id}`, { expected_version: ov, reason: "UR02 đổi liên hệ", delivery_address: "Địa chỉ mới", recipient_phone: "0911111111" });
  check("AC-14.3", "sửa SĐT, địa chỉ khi đã có vận đơn nháp; tăng phiên bản đơn và vận đơn; ghi AuditLog", r.ok && v() === ov + 1 && F.shipRow(s.id).version === sv + 1 && orderRow(o.id).recipient_phone === "0911111111" && audits(o.id).some((x) => x.reason === "UR02 đổi liên hệ"), { http: short(r), ov, nv: v(), sv, nsv: F.shipRow(s.id).version });
  r = await co.patch(`/orders/${o.id}`, { expected_version: v(), delivery_address: "Không lý do" });
  check("AC-14.3", "thiếu lý do bị từ chối", !r.ok, short(r));
  r = await co.patch(`/orders/${o.id}`, { expected_version: ov, reason: "UR02 version cũ", delivery_address: "Version cũ" });
  check("AC-14.3", "expected_version cũ bị từ chối", r.status === 409 && orderRow(o.id).delivery_address === "Địa chỉ mới", short(r));
  r = await co.patch(`/orders/${o.id}`, { expected_version: v(), reason: "UR02 địa chỉ rỗng", delivery_address: "   " });
  check("AC-14.3", "địa chỉ rỗng bị từ chối", !r.ok, short(r));
  for (const [label, val] of [["chuỗi rỗng", ""], ["null", null]]) {
    r = await co.patch(`/orders/${o.id}`, { expected_version: v(), reason: "UR02 xóa SĐT", recipient_phone: val });
    check("AC-14.3", `SĐT ${label} bị từ chối`, !r.ok && !!orderRow(o.id).recipient_phone, `${short(r)} | SĐT trong DB: ${JSON.stringify(orderRow(o.id).recipient_phone)}`);
    if (r.ok) await co.patch(`/orders/${o.id}`, { expected_version: v(), reason: "UR02 trả SĐT", recipient_phone: "0911111111" });
  }
  for (const who of [picker.client, admin]) {
    r = await who.patch(`/orders/${o.id}`, { expected_version: v(), reason: "UR02 sai vai trò", delivery_address: "X" });
    check("AC-14.3", `vai trò không phải điều phối (${who.name.replace(/-.*/, "")}) bị từ chối`, r.status === 403, short(r));
  }
  // đối tác từ chối nhận: vẫn trước lần bàn giao thành công
  await F.ready(o.id, picker).catch(async () => { const w2 = await F.staff(w); await F.ready(o.id, w2); });
  L.must(await co.post(`/carrier-demo/shipments/${s.id}/handover-rejections`, { expected_version: F.shipRow(s.id).version, reason: "UR02 đối tác từ chối" }), "reject");
  r = await co.patch(`/orders/${o.id}`, { expected_version: v(), reason: "UR02 sau khi đối tác từ chối", delivery_address: "Sau từ chối" });
  check("AC-14.3", "vẫn sửa được sau khi đối tác từ chối nhận", r.ok, short(r));
  L.must(await F.handover(s.id, a.id), "handover");
  r = await co.patch(`/orders/${o.id}`, { expected_version: v(), reason: "UR02 sau bàn giao", delivery_address: "Sau bàn giao" });
  check("AC-14.3", "sau bàn giao thành công thì từ chối sửa", !r.ok && orderRow(o.id).delivery_address === "Sau từ chối", short(r));
});

await block("AC-14.4", async () => {
  const w = await F.warehouse([[p1, 10]]);
  const who = await F.staff(w);
  const o = await F.confirmed([[p1, 3]], w);
  const a = F.lot(o.id);
  await F.assign(o.id, who);
  const s = L.must(await F.shipment(a.id, car), "shipment");
  let r = await co.post(`/orders/${o.id}/cancel`, {});
  check("AC-14.4", "hủy đơn đã xác nhận mà không có lý do bị từ chối", !r.ok && orderRow(o.id).status === "CONFIRMED", short(r));
  r = await co.post(`/orders/${o.id}/cancel`, { reason: "UR02 khách hủy" });
  const al = allocs(o.id);
  check("AC-14.4", "hủy nguyên tử đơn, lô, nhiệm vụ, vận đơn nháp", r.ok && orderRow(o.id).status === "CANCELLED" && al.every((x) => x.status === "CANCELLED" && x.task === "CANCELLED") && F.shipRow(s.id).status === "CANCELLED", { http: short(r), al, ship: F.shipRow(s.id).status });
  check("AC-14.4", "nhả đúng lượng giữ (RELEASE), không cộng tồn thực tế", same(stock(w.id, p1.id), { q: 10, r: 0 }) && moves(o.id).filter((m) => m.t === "RELEASE" && m.r === -3 && m.q === 0).length === 1, { s: stock(w.id, p1.id), m: moves(o.id) });
  check("AC-14.4", "lý do nằm trong AuditLog", audits(o.id).some((x) => x.reason === "UR02 khách hủy"), audits(o.id).map((x) => [x.action, x.reason]));
});

await block("AC-14.5", async () => {
  const w = await F.warehouse([[p1, 10]]);
  const who = await F.staff(w);
  const { o } = await F.handedOver([[p1, 2]], w, who, car);
  const before = stock(w.id, p1.id);
  const r = await co.post(`/orders/${o.id}/cancel`, { reason: "UR02 hủy sau bàn giao" });
  check("AC-14.5", "đơn đã có lô HANDED_OVER không hủy được", !r.ok && orderRow(o.id).status === "CONFIRMED" && same(stock(w.id, p1.id), before), short(r));
});

await block("AC-15.1", async () => {
  const enough = await F.warehouse([[p1, 10], [p2, 10]]), lack = await F.warehouse([[p1, 10], [p2, 1]]);
  const unknown = await F.warehouse([[p1, 10]]), off = await F.warehouse([[p1, 10], [p2, 10]]);
  L.must(await co.patch(`/warehouses/${off.id}`, { active: false, acknowledge_warnings: true }), "deactivate");
  const o = await F.draft([[p1, 3], [p2, 3]]);
  const before = orderRow(o.id);
  const r = await co.get(`/orders/${o.id}/availability`);
  const list = L.data(r).warehouses ?? L.data(r).items ?? [];
  const by = Object.fromEntries(list.map((x) => [x.warehouse_id ?? x.id, x]));
  const st = (w) => by[w.id]?.status ?? by[w.id]?.availability;
  check("AC-15.1", "chỉ đánh giá kho active", r.ok && !by[off.id] && !!by[enough.id], { keys: Object.keys(L.data(r)), off: by[off.id] });
  check("AC-15.1", "phân biệt ENOUGH / SHORTAGE / UNKNOWN", st(enough) === "ENOUGH" && st(lack) === "SHORTAGE" && st(unknown) === "UNKNOWN", { enough: st(enough), lack: st(lack), unknown: st(unknown), sample: by[lack.id] });
  check("AC-15.1", "không đổi đơn/tồn, không tạo lô", same(orderRow(o.id), before) && allocs(o.id).length === 0 && moves(o.id).length === 0 && stock(enough.id, p1.id).r === 0);
});

await block("AC-15.2", async () => {
  const a = await F.warehouse([[p1, 10]]), b = await F.warehouse([[p1, 10]]), lack = await F.warehouse([[p1, 1]]);
  const o = await F.draft([[p1, 2]]);
  const bad = await co.post(`/orders/${o.id}/confirm`, { warehouse_id: lack.id });
  check("AC-15.2", "chọn kho thiếu thì bị từ chối", !bad.ok && orderRow(o.id).status === "DRAFT", short(bad));
  const r = await co.post(`/orders/${o.id}/confirm`, { warehouse_id: b.id });
  check("AC-15.2", "điều phối tự chọn một kho đủ (không cần tọa độ)", r.ok && allocs(o.id)[0].warehouse_id === b.id && stock(a.id, p1.id).r === 0 && stock(b.id, p1.id).r === 2, short(r));
});

await block("AC-15.3", async () => {
  const x = await F.warehouse([[p1, 3]]), y = await F.warehouse([[p1, 3]]);
  const p = await F.product();
  for (const w of [x, y]) L.must(await co.put(`/warehouses/${w.id}/inventory/${p.id}`, { quantity: 3, expected_version: 0, reason: "UR02" }), "stock");
  const o = await F.draft([[p, 5]]);
  const r = await co.get(`/orders/${o.id}/availability`);
  const d = L.data(r), list = d.warehouses ?? d.items ?? [];
  const mine = list.filter((w) => [x.id, y.id].includes(w.warehouse_id ?? w.id));
  check("AC-15.3", "hai kho cộng lại đủ nhưng không kho nào đủ: đều SHORTAGE, không cho xác nhận", mine.length === 2 && mine.every((w) => (w.status ?? w.availability) === "SHORTAGE") && d.can_confirm === false, { can_confirm: d.can_confirm, mine });
  check("AC-15.3", "hiển thị phần thiếu theo từng dòng", JSON.stringify(mine[0]).match(/short|missing|lines|items/i) !== null, mine[0]);
  const c = await co.post(`/orders/${o.id}/confirm`, { warehouse_id: x.id });
  check("AC-15.3", "xác nhận bị từ chối, không tự chia", !c.ok && orderRow(o.id).status === "DRAFT" && allocs(o.id).length === 0 && stock(x.id, p.id).r === 0 && stock(y.id, p.id).r === 0, short(c));
  const it = one(`select id from order_items where order_id=${lit(o.id)}`);
  const s = await co.post(`/fulfillment/orders/${o.id}/approve`, { lines: [{ order_item_id: it.id, warehouse_id: x.id, quantity: 3 }, { order_item_id: it.id, warehouse_id: y.id, quantity: 2 }] });
  check("AC-15.3", "đường API cũ cũng không chia được hai kho", !s.ok && allocs(o.id).length === 0, short(s));
});

await block("AC-16.1", async () => {
  const off = await F.warehouse([[p1, 10], [p2, 10]]), part = await F.warehouse([[p1, 10], [p2, 1]]), ok = await F.warehouse([[p1, 10], [p2, 10]]);
  L.must(await co.patch(`/warehouses/${off.id}`, { active: false, acknowledge_warnings: true }), "deactivate");
  const o = await F.draft([[p1, 2], [p2, 2]]);
  let r = await co.post(`/orders/${o.id}/confirm`, { warehouse_id: off.id });
  check("AC-16.1", "kho ngừng hoạt động bị từ chối", !r.ok && allocs(o.id).length === 0 && stock(off.id, p1.id).r === 0, short(r));
  r = await co.post(`/orders/${o.id}/confirm`, { warehouse_id: part.id });
  check("AC-16.1", "kho thiếu một mặt hàng: không giữ gì", !r.ok && stock(part.id, p1.id).r === 0 && stock(part.id, p2.id).r === 0 && orderRow(o.id).status === "DRAFT", short(r));
  r = await co.post(`/orders/${o.id}/confirm`, { warehouse_id: ok.id });
  check("AC-16.1", "kho đủ: giữ tồn, tạo lô và nhiệm vụ, chưa trừ tồn thực tế", r.ok && same(stock(ok.id, p1.id), { q: 10, r: 2 }) && same(stock(ok.id, p2.id), { q: 10, r: 2 }) && allocs(o.id).length === 1 && !!allocs(o.id)[0].task_id, short(r));
});

await block("AC-16.2", async () => {
  let good = 0; const notes = [];
  for (let i = 0; i < 5; i++) {
    const w = await F.warehouse([[p1, 5]]);
    const a = await F.draft([[p1, 5]]), b = await F.draft([[p1, 5]]);
    const res = await Promise.all([co.post(`/orders/${a.id}/confirm`, { warehouse_id: w.id }), co.post(`/orders/${b.id}/confirm`, { warehouse_id: w.id })]);
    const winners = res.filter((r) => r.ok).length;
    const loser = res[0].ok ? b : a;
    if (winners === 1 && same(stock(w.id, p1.id), { q: 5, r: 5 }) && orderRow(loser.id).status === "DRAFT" && allocs(loser.id).length === 0) good++; else notes.push({ i, res: res.map(short), s: stock(w.id, p1.id) });
  }
  check("AC-16.2", "5 vòng hai đơn tranh tồn cuối: mỗi vòng đúng 1 đơn giữ được", good === 5, { good, notes });
  let once = 0; const n2 = [];
  for (let i = 0; i < 3; i++) {
    const w = await F.warehouse([[p1, 20]]);
    const o = await F.draft([[p1, 5]]);
    const res = await Promise.all([1, 2, 3].map(() => co.post(`/orders/${o.id}/confirm`, { warehouse_id: w.id })));
    if (stock(w.id, p1.id).r === 5 && allocs(o.id).length === 1) once++; else n2.push({ res: res.map(short), s: stock(w.id, p1.id) });
  }
  check("AC-16.2", "cùng một đơn xác nhận 3 lần song song: chỉ giữ một lần", once === 3, { once, n2 });
});

await block("AC-16.3", async () => {
  const a = await F.warehouse([[p1, 5]]), b = await F.warehouse([[p1, 5]]);
  const o = await F.confirmed([[p1, 5]], a);
  const lot = F.lot(o.id);
  const s = L.must(await F.shipment(lot.id, car), "shipment");
  let r = await co.post(`/orders/${o.id}/reallocate`, { warehouse_id: b.id, allocation_id: lot.id });
  check("AC-16.3", "thiếu lý do bị từ chối", !r.ok && stock(a.id, p1.id).r === 5, short(r));
  r = await co.post(`/orders/${o.id}/reallocate`, { warehouse_id: b.id, allocation_id: lot.id, reason: "UR02 đổi kho" });
  const al = allocs(o.id), old = al.find((x) => x.id === lot.id), neu = al.find((x) => x.id !== lot.id);
  check("AC-16.3", "giữ kho mới, nhả kho cũ, không đổi tồn thực tế", r.ok && same(stock(a.id, p1.id), { q: 5, r: 0 }) && same(stock(b.id, p1.id), { q: 5, r: 5 }), { http: short(r), a: stock(a.id, p1.id), b: stock(b.id, p1.id) });
  check("AC-16.3", "nhiệm vụ và vận đơn nháp cũ được cập nhật; có lý do trong lịch sử", old?.status === "CANCELLED" && neu?.status === "HELD" && neu?.task && F.shipRow(s.id).status !== "DRAFT" && [...audits(o.id), ...audits(lot.id), ...audits(neu.id)].some((x) => x.reason === "UR02 đổi kho"), { old, neu, ship: F.shipRow(s.id).status });
});

await block("AC-16.4", async () => {
  const a = await F.warehouse([[p1, 20]]), lack = await F.warehouse([[p1, 1]]);
  const who = await F.staff(a);
  const o = await F.confirmed([[p1, 5]], a);
  const lot = F.lot(o.id);
  const s = L.must(await F.shipment(lot.id, car), "shipment");
  let r = await co.post(`/orders/${o.id}/reallocate`, { warehouse_id: lack.id, allocation_id: lot.id, reason: "UR02 sang kho thiếu" });
  check("AC-16.4", "phân bổ lại thất bại thì giữ nguyên phương án cũ", !r.ok && same(stock(a.id, p1.id), { q: 20, r: 5 }) && stock(lack.id, p1.id).r === 0 && allocs(o.id).length === 1 && allocs(o.id)[0].status === "HELD" && F.shipRow(s.id).status === "DRAFT", short(r));
  await F.ready(o.id, who);
  L.must(await F.handover(s.id, lot.id), "handover");
  L.must(await F.result(s.id, lot.id, [3]), "result");
  L.must(await F.giveBack(who, s.id, lot.id, [[2, 0]]), "return");
  const it = one(`select id from order_items where order_id=${lit(o.id)}`);
  L.must(await co.post(`/reconciliation/orders/${o.id}/supplements`, { warehouse_id: a.id, lines: [{ order_item_id: it.id, quantity: 2 }], reason: "UR02 giao bù" }), "supplement");
  const sup = allocs(o.id).find((x) => x.origin_allocation_id);
  const t = await F.assign(o.id, who, sup.id);
  const s2 = L.must(await F.shipment(sup.id, car), "shipment 2");
  const other = await F.warehouse([[p1, 20]]);
  const rr = await co.post(`/orders/${o.id}/reallocate`, { warehouse_id: other.id, allocation_id: sup.id, reason: "UR02 đổi kho lô giao bù" });
  check("AC-16.3", "phân bổ lại lô giao bù chưa bàn giao", rr.ok, `${short(rr)}; kho mới đang giữ ${stock(other.id, p1.id).r}`);
  const before = stock(a.id, p1.id);
  r = await co.post(`/reconciliation/orders/${o.id}/supplements/${sup.id}/cancel`, {});
  check("AC-16.4", "hủy lô bổ sung thiếu lý do bị từ chối", !r.ok, short(r));
  const many = await Promise.all([1, 2, 3].map(() => co.post(`/reconciliation/orders/${o.id}/supplements/${sup.id}/cancel`, { reason: "UR02 khách dừng nhận" })));
  const now = stock(a.id, p1.id), al = allocs(o.id);
  check("AC-16.4", "hủy lô bổ sung: hủy nhiệm vụ và vận đơn nháp, nhả đúng một lần (3 yêu cầu song song)", many.some((x) => x.ok) && now.r === before.r - 2 && now.q === before.q && al.find((x) => x.id === sup.id).status === "CANCELLED" && al.find((x) => x.id === sup.id).task === "CANCELLED" && F.shipRow(s2.id).status === "CANCELLED" && moves(o.id).filter((m) => m.t === "RELEASE").length === 1, { res: many.map(short), before, now, rel: moves(o.id).filter((m) => m.t === "RELEASE") });
  check("AC-16.4", "không hủy đơn gốc", orderRow(o.id).status === "CONFIRMED");
});

L.save("pbi05");
console.log("tổng:", L.results.length, "lỗi:", L.results.filter((x) => !x.pass).length);
