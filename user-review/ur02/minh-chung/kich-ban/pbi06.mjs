// AC-17.1 .. AC-19.3
import * as L from "./lib.mjs";
import * as F from "./fx.mjs";
const { check, rows, one, lit, short, stock, allocs, audits } = L;
const { co, admin } = F;
const block = async (ac, fn) => { try { await fn(); } catch (e) { check(ac, "ca bị lỗi khi chạy", false, String(e.message ?? e).slice(0, 400)); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const user = (id) => one(`select warehouse_id, active from users where id=${lit(id)}`);
const task = (id) => one(`select status::text, assignee_id, reason from warehouse_tasks where id=${lit(id)}`);
const act = (who, t, body) => who.patch(`/fulfillment/tasks/${t}`, body);
const setStaff = (u, w, by = co) => by.patch(`/fulfillment/staff/${u.id}`, { warehouse_id: w ? w.id : null });
const taskLog = (t, reason) => one(`select l.action, l.before_state, l.after_state, u.username actor from audit_logs l join users u on u.id=l.actor_id where l.reason=${lit(reason)} and l.after_state->>'task_id'=${lit(t)}`);
const userRow = (id) => L.data({ body: null }) ?? one(`select version from users where id=${lit(id)}`);
const lockUser = async (u) => { const v = one(`select version from users where id=${lit(u.id)}`).version; return L.must(await admin.patch(`/admin/users/${u.id}`, { active: false, expected_version: v }), "lock user"); };

const p = await F.product(), car = await F.carrier();
const w1 = await F.warehouse([[p, 200]]), w2 = await F.warehouse([[p, 200]]), off = await F.warehouse([[p, 5]]);
L.must(await co.patch(`/warehouses/${off.id}`, { active: false, acknowledge_warnings: true }), "off");

await block("AC-17.1", async () => {
  const s = await F.staff();
  const list = await co.get("/fulfillment/staff");
  check("AC-17.1", "điều phối tra cứu được nhân viên", list.ok && JSON.stringify(L.data(list)).includes(s.username), short(list));
  let r = await setStaff(s, w1);
  check("AC-17.1", "gán vào kho", r.ok && user(s.id).warehouse_id === w1.id, short(r));
  r = await setStaff(s, w2);
  check("AC-17.1", "chuyển kho (mỗi người một kho)", r.ok && user(s.id).warehouse_id === w2.id, short(r));
  r = await setStaff(s, null);
  check("AC-17.1", "gỡ khỏi kho", r.ok && user(s.id).warehouse_id === null, short(r));
  r = await setStaff(s, off);
  check("AC-17.1", "không gán vào kho đã ngừng", !r.ok && user(s.id).warehouse_id === null, short(r));
  check("AC-17.1", "mỗi lần gán/chuyển/gỡ có AuditLog", audits(s.id).filter((a) => a.action.includes("WAREHOUSE") || a.after_state).length >= 3, audits(s.id).map((a) => a.action));
  for (const [who, c] of [["quản trị", admin], ["nhân viên kho", (await F.staff(w1)).client]]) {
    r = await setStaff(s, w1, c);
    check("AC-17.1", `${who} không được gán kho`, r.status === 403, short(r));
  }
});

await block("AC-17.2", async () => {
  const w = await F.warehouse([[p, 100]]);
  const s = await F.staff(w), mate = await F.staff(w);
  for (const stage of ["ASSIGNED", "IN_PROGRESS", "READY", "BLOCKED"]) {
    const o = await F.confirmed([[p, 1]], w);
    const t = await F.assign(o.id, s);
    if (stage !== "ASSIGNED") L.must(await act(s.client, t, { action: "start" }), "start");
    if (stage === "READY") L.must(await act(s.client, t, { action: "ready" }), "ready");
    if (stage === "BLOCKED") L.must(await act(s.client, t, { action: "report", reason: "UR02 thiếu" }), "report");
    const a = await setStaff(s, w2), b = await setStaff(s, null);
    check("AC-17.2", `còn nhiệm vụ ${stage}: không chuyển, không gỡ được`, !a.ok && !b.ok && user(s.id).warehouse_id === w.id, `${short(a)} / ${short(b)}`);
    L.must(await act(co, t, { action: "transfer", assignee_id: mate.id, reason: "UR02 chuyển giao" }), "transfer");
  }
  const r = await setStaff(s, w2);
  check("AC-17.2", "sau khi chuyển giao hết nhiệm vụ thì chuyển kho được", r.ok && user(s.id).warehouse_id === w2.id, short(r));
});

await block("AC-18.1", async () => {
  const o = await F.confirmed([[p, 1]], w1);
  const t = allocs(o.id)[0].task_id;
  const other = await F.staff(w2), locked = await F.staff(w1), none = await F.staff(), good = await F.staff(w1);
  await lockUser(locked);
  const coId = one(`select id from users where username='coordinator01'`).id;
  for (const [label, id] of [["nhân viên kho khác", other.id], ["tài khoản đã khóa", locked.id], ["nhân viên chưa gán kho", none.id], ["tài khoản điều phối", coId]]) {
    const r = await act(co, t, { action: "assign", assignee_id: id });
    check("AC-18.1", `từ chối phân công ${label}`, !r.ok && task(t).assignee_id === null, short(r));
  }
  let r = await act(good.client, t, { action: "assign", assignee_id: good.id });
  check("AC-18.1", "nhân viên kho không tự phân công được", r.status === 403, short(r));
  r = await act(co, t, { action: "assign", assignee_id: good.id });
  check("AC-18.1", "phân công đúng nhân viên đang hoạt động, cùng kho", r.ok && task(t).status === "ASSIGNED" && task(t).assignee_id === good.id, short(r));
});

await block("AC-18.2", async () => {
  const w = await F.warehouse([[p, 100]]);
  const a = await F.staff(w), b = await F.staff(w), c = await F.staff(w), far = await F.staff(w2);
  const o = await F.confirmed([[p, 3]], w);
  const t = await F.assign(o.id, a);
  L.must(await act(a.client, t, { action: "start" }), "start");
  await lockUser(a);
  const before = stock(w.id, p.id);
  let r = await act(co, t, { action: "transfer", assignee_id: b.id });
  check("AC-18.2", "chuyển giao thiếu lý do bị từ chối", !r.ok && task(t).assignee_id === a.id, short(r));
  r = await act(co, t, { action: "transfer", assignee_id: far.id, reason: "UR02" });
  check("AC-18.2", "không chuyển cho người kho khác", !r.ok && task(t).assignee_id === a.id, short(r));
  r = await act(co, t, { action: "assign", assignee_id: b.id });
  check("AC-18.2", "không dùng assign để giao lại nhiệm vụ đã có người", !r.ok && task(t).assignee_id === a.id, short(r));
  r = await act(co, t, { action: "transfer", assignee_id: b.id, reason: "UR02 người cũ bị khóa" });
  check("AC-18.2", "chuyển giao: giữ nguyên trạng thái và lượng giữ", r.ok && task(t).assignee_id === b.id && task(t).status === "IN_PROGRESS" && same(stock(w.id, p.id), before), { http: short(r), t: task(t) });
  const log = taskLog(t, "UR02 người cũ bị khóa");
  check("AC-18.2", "AuditLog ghi người cũ, người mới, người thao tác, lý do", log?.before_state.assignee_id === a.id && log?.after_state.assignee_id === b.id && log?.actor === "coordinator01", { log });
  L.must(await act(b.client, t, { action: "ready" }), "ready");
  const s = L.must(await F.shipment(allocs(o.id)[0].id, car), "ship");
  L.must(await F.handover(s.id, allocs(o.id)[0].id), "handover");
  r = await act(co, t, { action: "transfer", assignee_id: c.id, reason: "UR02 sau bàn giao" });
  check("AC-18.2", "không chuyển giao nhiệm vụ đã kết thúc", !r.ok && task(t).assignee_id === b.id, short(r));
});

await block("AC-18.3", async () => {
  const s = await F.staff(w1);
  const o = await F.confirmed([[p, 1]], w1);
  const t = await F.assign(o.id, s);
  L.must(await act(s.client, t, { action: "start" }), "start");
  L.must(await act(s.client, t, { action: "report", reason: "UR02 thiếu hàng" }), "report");
  let r = await act(s.client, t, { action: "resume", reason: "UR02" });
  check("AC-18.3", "nhân viên kho không tự mở lại", r.status === 403 && task(t).status === "BLOCKED", short(r));
  r = await act(co, t, { action: "resume" });
  check("AC-18.3", "mở lại thiếu lý do bị từ chối", !r.ok && task(t).status === "BLOCKED", short(r));
  const a = await act(s.client, t, { action: "start" }), b = await act(s.client, t, { action: "ready" });
  check("AC-18.3", "chưa xử lý thì nhiệm vụ giữ BLOCKED, không làm tiếp được", !a.ok && !b.ok && task(t).status === "BLOCKED", `${short(a)} / ${short(b)}`);
  r = await act(co, t, { action: "resume", reason: "UR02 đã đủ hàng" });
  check("AC-18.3", "điều phối mở lại kèm lý do", r.ok && task(t).status === "ASSIGNED" && taskLog(t, "UR02 đã đủ hàng")?.action === "WAREHOUSE_TASK_RESUME", { http: short(r), t: task(t) });
});

await block("AC-19.1", async () => {
  const w = await F.warehouse([[p, 10]]);
  const me = await F.staff(w), mate = await F.staff(w), far = await F.staff(w2);
  const o = await F.confirmed([[p, 1]], w);
  const t = await F.assign(o.id, me);
  const see = async (u) => JSON.stringify(L.data(await u.client.get("/fulfillment"))).includes(t);
  check("AC-19.1", "chỉ người được giao thấy nhiệm vụ (đồng nghiệp cùng kho và kho khác không thấy)", (await see(me)) && !(await see(mate)) && !(await see(far)), { me: await see(me), mate: await see(mate), far: await see(far) });
  let r = await act(me.client, t, { action: "ready" });
  check("AC-19.1", "không nhảy ASSIGNED → READY", !r.ok && task(t).status === "ASSIGNED", short(r));
  const a = await act(mate.client, t, { action: "start" }), b = await act(far.client, t, { action: "start" }), c = await act(co, t, { action: "start" });
  check("AC-19.1", "người khác không bắt đầu được", !a.ok && !b.ok && !c.ok && task(t).status === "ASSIGNED", [short(a), short(b), short(c)]);
  r = await act(me.client, t, { action: "start" });
  const r2 = await act(me.client, t, { action: "ready" });
  check("AC-19.1", "đúng người đi ASSIGNED → IN_PROGRESS → READY", r.ok && r2.ok && task(t).status === "READY", `${short(r)} / ${short(r2)}`);
});

await block("AC-19.2", async () => {
  const s = await F.staff(w1);
  const o = await F.confirmed([[p, 4]], w1);
  const t = await F.assign(o.id, s);
  L.must(await act(s.client, t, { action: "start" }), "start");
  let r = await act(s.client, t, { action: "report" });
  check("AC-19.2", "báo sai lệch thiếu lý do bị từ chối", !r.ok && task(t).status === "IN_PROGRESS", short(r));
  r = await act(s.client, t, { action: "report", reason: "UR02 chỉ đếm được 3/4" });
  check("AC-19.2", "báo sai lệch kèm lý do → BLOCKED", r.ok && task(t).status === "BLOCKED" && task(t).reason === "UR02 chỉ đếm được 3/4", { http: short(r), t: task(t) });
  r = await act(s.client, t, { action: "ready" });
  check("AC-19.2", "đang BLOCKED thì không xác nhận READY được", !r.ok && task(t).status === "BLOCKED", short(r));
});

await block("AC-19.3", async () => {
  const w = await F.warehouse([[p, 10]]);
  const s = await F.staff(w);
  const o = await F.confirmed([[p, 3]], w);
  const t = await F.assign(o.id, s);
  const base = stock(w.id, p.id), trail = [];
  for (const [who, body] of [[s.client, { action: "start" }], [s.client, { action: "report", reason: "UR02" }], [co, { action: "resume", reason: "UR02" }], [s.client, { action: "start" }], [s.client, { action: "ready" }]]) {
    L.must(await act(who, t, body), body.action);
    trail.push([body.action, stock(w.id, p.id), allocs(o.id)[0].status]);
  }
  check("AC-19.3", "start, report, resume, ready không đổi tồn, lượng giữ, lô vẫn HELD", trail.every(([, st, al]) => same(st, base) && al === "HELD") && same(base, { q: 10, r: 3 }), trail);
  const a = allocs(o.id)[0].id;
  const sh = L.must(await F.shipment(a, car), "ship");
  check("AC-19.3", "có vận đơn nhưng chưa bàn giao thì nhiệm vụ chưa hoàn tất", task(t).status === "READY" && same(stock(w.id, p.id), base));
  L.must(await F.handover(sh.id, a), "handover");
  check("AC-19.3", "chỉ khi bàn giao thành công nhiệm vụ mới hoàn tất và trừ tồn", task(t).status === "ISSUED" && same(stock(w.id, p.id), { q: 7, r: 0 }), { t: task(t), s: stock(w.id, p.id) });
});

L.save("pbi06");
console.log("tổng:", L.results.length, "lỗi:", L.results.filter((x) => !x.pass).length);
