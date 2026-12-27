// AC-20.1 .. AC-21.4
import * as L from "./lib.mjs";
import * as F from "./fx.mjs";
const { check, rows, one, lit, sql, short, stock, allocs, moves, audits, orderRow, key, future } = L;
const { co, admin } = F;
const block = async (ac, fn) => { try { await fn(); } catch (e) { check(ac, "ca bị lỗi khi chạy", false, String(e.message ?? e).slice(0, 400)); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const act = (who, t, body) => who.patch(`/fulfillment/tasks/${t}`, body);
const task = (id) => one(`select status::text from warehouse_tasks where id=${lit(id)}`).status;
const ship = (id) => F.shipRow(id);
const shipments = (alloc) => rows(`select id, status::text from carrier_shipments where allocation_id=${lit(alloc)}`);
const deducts = (orderId) => moves(orderId).filter((m) => m.t === "DEDUCT").length;
const setCarrier = async (c, active) => {
  const v = one(`select version from carriers where id=${lit(c.id)}`).version;
  return L.must(await admin.patch(`/admin/carriers/${c.id}`, { active, expected_version: v }), "carrier");
};

const p = await F.product(), car = await F.carrier(), car2 = await F.carrier(), dead = await F.carrier(false);
const home = await F.warehouse([[p, 500]]);
const picker = await F.staff(home);
const prepare = async (qty = 2, wh = home, who = picker, isReady = true) => {
  const o = await F.confirmed([[p, qty]], wh);
  const a = F.lot(o.id);
  const t = isReady ? await F.ready(o.id, who) : a.task_id;
  return { o, a, t };
};

await block("AC-20.1", async () => {
  const x = await prepare(2, home, picker, false), y = await prepare(2, home, picker, false);
  const before = stock(home.id, p.id);
  const r1 = await F.shipment(x.a.id, car), r2 = await F.shipment(y.a.id, car);
  check("AC-20.1", "lập được khi nhiệm vụ chưa READY, mã duy nhất, không đổi tồn", r1.ok && r2.ok && L.data(r1).tracking_code !== L.data(r2).tracking_code && same(stock(home.id, p.id), before), [short(r1), short(r2)]);
  const z = await prepare(1, home, picker, false);
  L.must(await co.post(`/orders/${z.o.id}/cancel`, { reason: "UR02" }), "cancel");
  const r3 = await F.shipment(z.a.id, car);
  check("AC-20.1", "lô đã hủy thì không lập được", !r3.ok, short(r3));
  const w = await F.confirmed([[p, 1]], home, { expected_delivery_at: future(1 / 60) });
  const wa = F.lot(w.id);
  console.log("chờ đơn quá hạn giao (70 giây)...");
  await new Promise((done) => setTimeout(done, 70_000));
  const f = await F.shipment(wa.id, car, future(1)), g = await F.shipment(wa.id, car, new Date(Date.now() - 3600_000).toISOString());
  check("AC-20.1", "lô hợp lệ của đơn đã quá hạn giao vẫn lập được vận đơn", f.ok || g.ok, `hạn tương lai: ${short(f)} | hạn đã qua: ${short(g)}`);
});

await block("AC-20.2", async () => {
  const x = await prepare(1);
  L.must(await F.shipment(x.a.id, car), "ship");
  const d = await F.shipment(x.a.id, car2);
  check("AC-20.2", "tạo trùng cho cùng lô bị từ chối", !d.ok && shipments(x.a.id).length === 1, short(d));
  let good = 0; const notes = [];
  for (let i = 0; i < 5; i++) {
    const y = await prepare(1, home, picker, false);
    const res = await Promise.all([car, car2, car].map((c) => F.shipment(y.a.id, c)));
    const n = shipments(y.a.id).filter((s) => s.status !== "CANCELLED").length;
    if (res.filter((r) => r.ok).length === 1 && n === 1) good++; else notes.push({ n, res: res.map(short) });
  }
  check("AC-20.2", "5 vòng tạo 3 vận đơn song song: mỗi lô chỉ 1", good === 5, { good, notes });
  const z = await prepare(1, home, picker, false);
  const r = await F.shipment(z.a.id, dead);
  check("AC-20.2", "đối tác đã ngừng bị từ chối", !r.ok && shipments(z.a.id).length === 0, short(r));
});

await block("AC-20.3", async () => {
  const x = await prepare(3, home, picker, false);
  const s = L.must(await F.shipment(x.a.id, car), "ship");
  const before = stock(home.id, p.id);
  const patch = (body) => co.patch(`/carrier-demo/shipments/${s.id}`, { expected_version: ship(s.id).version, reason: "UR02 sửa", ...body });
  let r = await patch({ carrier_id: car2.id });
  check("AC-20.3", "đổi sang đối tác đang hoạt động", r.ok && ship(s.id).carrier_id === car2.id, short(r));
  r = await patch({ carrier_id: dead.id });
  check("AC-20.3", "không đổi sang đối tác đã ngừng", !r.ok && ship(s.id).carrier_id === car2.id, short(r));
  r = await patch({ delivery_note: "UR02 ghi chú", handover_due_at: future(30) });
  check("AC-20.3", "sửa ghi chú, hạn bàn giao", r.ok, short(r));
  r = await co.post(`/carrier-demo/shipments/${s.id}/cancel`, { expected_version: ship(s.id).version, reason: "UR02 hủy vận đơn" });
  check("AC-20.3", "hủy vận đơn nháp; tạo, sửa, hủy không đổi tồn và lượng giữ", r.ok && ship(s.id).status === "CANCELLED" && same(stock(home.id, p.id), before), { http: short(r), before, now: stock(home.id, p.id) });
  check("AC-20.3", "có AuditLog cho tạo, sửa, hủy", audits(s.id).length >= 3, audits(s.id).map((a) => a.action));
  const again = await F.shipment(x.a.id, car);
  check("AC-20.3", "sau khi hủy lập lại được vận đơn cho lô đó", again.ok, short(again));
});

await block("AC-20.4", async () => {
  const x = await prepare(1);
  const s = L.must(await F.shipment(x.a.id, car), "ship");
  L.must(await F.handover(s.id, x.a.id), "handover");
  const before = ship(s.id);
  const a = await co.patch(`/carrier-demo/shipments/${s.id}`, { expected_version: before.version, reason: "UR02", carrier_id: car2.id });
  const b = await co.post(`/carrier-demo/shipments/${s.id}/cancel`, { expected_version: before.version, reason: "UR02" });
  check("AC-20.4", "vận đơn đã bàn giao không sửa, không hủy được", !a.ok && !b.ok && same(ship(s.id), before), [short(a), short(b)]);
});

await block("AC-21.1", async () => {
  const x = await prepare(2, home, picker, false);
  const s = L.must(await F.shipment(x.a.id, car), "ship");
  const before = stock(home.id, p.id);
  const unchanged = () => ship(s.id).status === "DRAFT" && same(stock(home.id, p.id), before);
  let r = await F.handover(s.id, x.a.id);
  check("AC-21.1", "nhiệm vụ chưa phân công/chưa READY thì chặn", !r.ok && unchanged(), short(r));
  await F.assign(x.o.id, picker);
  L.must(await act(picker.client, x.t, { action: "start" }), "start");
  r = await F.handover(s.id, x.a.id);
  check("AC-21.1", "đang soạn (IN_PROGRESS) thì chặn", !r.ok && unchanged(), short(r));
  L.must(await act(picker.client, x.t, { action: "ready" }), "ready");
  const c = await F.carrier();
  L.must(await co.patch(`/carrier-demo/shipments/${s.id}`, { expected_version: ship(s.id).version, reason: "UR02", carrier_id: c.id }), "carrier");
  await setCarrier(c, false);
  r = await F.handover(s.id, x.a.id);
  check("AC-21.1", "đối tác đã ngừng thì chặn", !r.ok && unchanged(), short(r));
  L.must(await co.post(`/carrier-demo/shipments/${s.id}/cancel`, { expected_version: ship(s.id).version, reason: "UR02" }), "cancel");
  r = await F.handover(s.id, x.a.id);
  check("AC-21.1", "vận đơn đã hủy thì chặn", !r.ok && same(stock(home.id, p.id), before), short(r));
});

await block("AC-21.2", async () => {
  const x = await prepare(4);
  const s = L.must(await F.shipment(x.a.id, car), "ship");
  const before = stock(home.id, p.id);
  const reject = (extra) => co.post(`/carrier-demo/shipments/${s.id}/handover-rejections`, { expected_version: ship(s.id).version, ...extra });
  let r = await reject({ reason: "UR02 đối tác từ chối nhận" });
  check("AC-21.2", "đối tác từ chối, hàng đủ: không bàn giao, không trừ/nhả tồn, giữ READY", r.ok && ship(s.id).status === "DRAFT" && task(x.t) === "READY" && same(stock(home.id, p.id), before), { http: short(r), t: task(x.t) });
  L.must(await co.patch(`/carrier-demo/shipments/${s.id}`, { expected_version: ship(s.id).version, reason: "UR02", carrier_id: car2.id }), "change carrier");
  const items = F.items(x.a.id);
  r = await F.handover(s.id, x.a.id, { lines: items.map((i) => ({ allocation_item_id: i.id, actual_quantity: i.quantity - 1 })) });
  check("AC-21.2", "kiểm đếm thiếu lúc bàn giao: không sang HANDED_OVER, không trừ tồn", !r.ok && ship(s.id).status === "DRAFT" && same(stock(home.id, p.id), before), short(r));
  r = await reject({ reason: "UR02 đếm thiếu 1", lines: items.map((i) => ({ allocation_item_id: i.id, actual_quantity: i.quantity - 1 })) });
  check("AC-21.2", "báo sai lệch khi bàn giao: nhiệm vụ về BLOCKED, giữ nguyên tồn", r.ok && task(x.t) === "BLOCKED" && ship(s.id).status === "DRAFT" && same(stock(home.id, p.id), before), { http: short(r), t: task(x.t) });
  L.must(await act(co, x.t, { action: "resume", reason: "UR02 đã bù đủ" }), "resume");
  L.must(await act(picker.client, x.t, { action: "start" }), "start");
  L.must(await act(picker.client, x.t, { action: "ready" }), "ready");
  r = await F.handover(s.id, x.a.id);
  check("AC-21.2", "xử lý xong thì bàn giao lại được", r.ok && ship(s.id).status === "HANDED_OVER", short(r));
});

await block("AC-21.3", async () => {
  const q = await F.product();
  const w = await F.warehouse([[q, 10]]);
  const who = await F.staff(w);
  const o = await F.confirmed([[q, 4]], w);
  const a = F.lot(o.id);
  L.must(await co.patch(`/warehouses/${w.id}`, { active: false, acknowledge_warnings: true }), "wh off");
  L.must(await co.patch(`/products/${q.id}`, { active: false, acknowledge_warnings: true }), "product off");
  const t = await F.ready(o.id, who);
  const s = L.must(await F.shipment(a.id, car), "ship");
  const r = await F.handover(s.id, a.id);
  const al = allocs(o.id)[0], m = moves(o.id).filter((x) => x.t === "DEDUCT");
  check("AC-21.3", "kho và sản phẩm ngừng sau phân bổ vẫn bàn giao được", r.ok && ship(s.id).status === "HANDED_OVER" && al.status === "ISSUED" && task(t) === "ISSUED", { http: short(r), al: al.status });
  check("AC-21.3", "giảm cùng lúc quantity và reserved, đúng một DEDUCT, có AuditLog", same(stock(w.id, q.id), { q: 6, r: 0 }) && m.length === 1 && m[0].q === -4 && m[0].r === -4 && [...audits(s.id), ...audits(a.id)].some((x) => /HAND/i.test(x.action)), { s: stock(w.id, q.id), m, au: [...audits(s.id), ...audits(a.id)].map((x) => x.action) });
});

await block("AC-21.4", async () => {
  const fresh = async () => {
    const w = await F.warehouse([[p, 10]]), who = await F.staff(w), other = await F.warehouse([[p, 10]]);
    const x = await prepare(5, w, who);
    const s = L.must(await F.shipment(x.a.id, car), "ship");
    return { ...x, w, other, s };
  };
  let good = 0; let notes = [];
  for (let i = 0; i < 5; i++) {
    const x = await fresh();
    const res = await Promise.all([1, 2, 3, 4].map(() => F.handover(x.s.id, x.a.id, { version: ship(x.s.id).version })));
    if (res.filter((r) => r.ok).length === 1 && deducts(x.o.id) === 1 && same(stock(x.w.id, p.id), { q: 5, r: 0 })) good++; else notes.push({ res: res.map(short), d: deducts(x.o.id), s: stock(x.w.id, p.id) });
  }
  check("AC-21.4", "5 vòng 4 lệnh bàn giao song song: đúng một DEDUCT", good === 5, { good, notes });
  for (const [label, rival] of [["hủy đơn", (x) => co.post(`/orders/${x.o.id}/cancel`, { reason: "UR02 tranh chấp" })],
    ["phân bổ lại", (x) => co.post(`/orders/${x.o.id}/reallocate`, { warehouse_id: x.other.id, allocation_id: x.a.id, reason: "UR02 tranh chấp" })]]) {
    let ok = 0, won = { handover: 0, rival: 0 }; const lose = new Set(); notes = [];
    const delays = [-40, -20, -10, -5, -2, 0, 0, 2, 5, 10, 20, 40];  // âm: lệnh đối thủ đi trước
    for (const ms of delays) {
      const x = await fresh();
      const version = ship(x.s.id).version;
      const lines = F.items(x.a.id).map((i) => ({ allocation_item_id: i.id, actual_quantity: i.quantity }));
      const after = (d, fn) => new Promise((done) => setTimeout(done, d)).then(fn);
      const res = await Promise.all([after(Math.max(-ms, 0), () => F.handover(x.s.id, x.a.id, { version, lines })), after(Math.max(ms, 0), () => rival(x))]);
      const [h, v] = res;
      const st = stock(x.w.id, p.id), d = deducts(x.o.id);
      const handed = h.ok && !v.ok && d === 1 && same(st, { q: 5, r: 0 }) && ship(x.s.id).status === "HANDED_OVER";
      const rivalled = !h.ok && v.ok && d === 0 && same(st, { q: 10, r: 0 }) && ship(x.s.id).status === "CANCELLED";
      if (handed || rivalled) { ok++; won[handed ? "handover" : "rival"]++; lose.add(short(handed ? v : h)); } else notes.push({ h: short(h), v: short(v), d, st, ship: ship(x.s.id).status });
    }
    check("AC-21.4", `${delays.length} vòng bàn giao tranh với ${label}: chỉ một bên thắng, tồn khớp`, ok === delays.length, { ok, won, lose: [...lose], notes });
    console.log("   ", label, JSON.stringify(won), [...lose].join(" | "));
  }
  for (const [table, cond] of [["audit_logs", "true"], ["inventory_movements", "NEW.movement_type::text = 'DEDUCT'"]]) {
    const x = await fresh();
    const before = stock(x.w.id, p.id);
    sql(`create or replace function ur02_boom() returns trigger language plpgsql as $f$ begin if ${cond} then raise exception 'UR02 ép lỗi'; end if; return NEW; end $f$;
         create trigger ur02_boom before insert on ${table} for each row execute function ur02_boom();`);
    let r;
    try { r = await F.handover(x.s.id, x.a.id); }
    finally { sql(`drop trigger ur02_boom on ${table}; drop function ur02_boom();`); }
    check("AC-21.4", `ép lỗi khi ghi ${table} giữa giao dịch: rollback hết`, !r.ok && ship(x.s.id).status === "DRAFT" && task(x.t) === "READY" && same(stock(x.w.id, p.id), before) && deducts(x.o.id) === 0, { http: r.status, ship: ship(x.s.id).status, st: stock(x.w.id, p.id) });
  }
});

L.save("pbi07");
console.log("tổng:", L.results.length, "lỗi:", L.results.filter((x) => !x.pass).length);
