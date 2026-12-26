
// ===== UR04 — ca do reviewer bổ sung =====
async function ur04Task(co) {
  const wh = await warehouse(co);
  const product = await post("/products", co, { product_code: code(), name: "SKU UR04", unit: "cai", current_unit_price_vnd: "1000" });
  await request("/warehouses/" + wh.id + "/inventory/" + product.id, 200, { session: co, method: "PUT", body: { quantity: 10, reason: "UR04: khởi tạo tồn" } });
  const order = await post("/orders", co, {
    order_code: code(), recipient_name: "Người nhận UR04", recipient_phone: "0900000004",
    delivery_address: "Hà Nội", items: [{ product_id: product.id, quantity: 4 }],
  });
  await post("/orders/" + order.id + "/confirm", co, { warehouse_id: wh.id }, 200);
  const { items: [lot] } = await get("/fulfillment?order_id=" + order.id, co);
  const a = await makeAccount("warehouse01"), b = await makeAccount("warehouse01");
  for (const user of [a, b]) await patch(staffPath(user), co, { warehouse_id: wh.id });
  await patch("/fulfillment/tasks/" + lot.task.id, co, { action: "assign", assignee_id: a.id });
  return { wh, product, order, lot, a, b, path: "/fulfillment/tasks/" + lot.task.id, balance: () => stock(wh.id, product.id) };
}
const ur04TaskRow = async (id) => (await rows("SELECT status::text,assignee_id,reason,version FROM warehouse_tasks WHERE id=$1", [id]))[0];
const ur04Counts = async (lot) => ({
  movements: (await rows("SELECT id FROM inventory_movements WHERE reference_id=$1", [lot.id])).length,
  audit: (await rows("SELECT id FROM audit_logs WHERE entity_id=$1", [lot.id])).length,
});

test("UR04-TC-03 nhân viên cùng kho không được giao thì không thao tác được task qua API", async (t) => {
  const co = await login("coordinator01");
  const { lot, a, b, path, balance } = await ur04Task(co);
  const before = await balance();
  const counts = await ur04Counts(lot);
  const start = await send(path, { method: "PATCH", session: b, body: { action: "start" } });
  const ready = await send(path, { method: "PATCH", session: b, body: { action: "ready" } });
  const saved = await ur04TaskRow(lot.task.id);
  const after = await ur04Counts(lot);
  const control = await send(path, { method: "PATCH", session: a, body: { action: "start" } });
  t.diagnostic(JSON.stringify({ start: [start.status, start.data?.code], ready: [ready.status, ready.data?.code], task: saved.status, assigneeIsA: saved.assignee_id === a.id, stock: await balance(), countsBefore: counts, countsAfter: after, controlStartByA: control.status }));
  assert.ok([403, 404].includes(start.status));
  assert.ok([403, 404].includes(ready.status));
  assert.equal(saved.status, "ASSIGNED");
  assert.equal(saved.assignee_id, a.id);
  assert.deepEqual(await balance(), before);
  assert.deepEqual(after, counts);
  assert.equal(control.status, 200);
});

test("UR04-TC-04 sai lệch chưa xử lý thì task vẫn BLOCKED", async (t) => {
  const co = await login("coordinator01");
  const { lot, a, path, balance } = await ur04Task(co);
  await patch(path, a, { action: "start" });
  await patch(path, a, { action: "report", reason: "UR04: thiếu 1 khi kiểm đếm" });
  const before = await balance();
  const blocked = await ur04TaskRow(lot.task.id);
  const early = await send(path, { method: "PATCH", session: a, body: { action: "ready" } });
  const resume = await send(path, { method: "PATCH", session: co, body: { action: "resume", reason: "UR04: kiểm tra khi chưa xử lý thiếu hàng" } });
  const saved = await ur04TaskRow(lot.task.id);
  t.diagnostic(JSON.stringify({ afterReport: blocked.status, readyWhileBlocked: [early.status, early.data?.code], resumeWithoutFix: [resume.status, resume.data?.code ?? null], taskAfterResume: saved.status, stockBefore: before, stockAfter: await balance() }));
  assert.equal(blocked.status, "BLOCKED");
  assert.equal(early.status, 409);
  assert.deepEqual(await balance(), before);
  assert.equal(saved.status, "BLOCKED");
});
