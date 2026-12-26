
// ===== UR04 — ca do reviewer bổ sung =====
const ur04 = () => "UR04-" + randomUUID().slice(0, 8);
async function ur04Order(co, items) {
  return api.post("/orders", co, {
    order_code: ur04(), recipient_name: "Người nhận UR04", recipient_phone: "0900000000",
    delivery_address: "Địa chỉ UR04", items,
  });
}
async function ur04Stock(quantities) {
  const co = await api.login("coordinator01");
  const warehouse = await api.post("/warehouses", co, { warehouse_code: ur04(), name: "Kho UR04", address: "Địa chỉ UR04" });
  const products = [];
  for (const quantity of quantities) {
    const product = await api.post("/products", co, { product_code: ur04(), name: "SKU UR04", unit: "cai", current_unit_price_vnd: "12345" });
    await api.request(`/warehouses/${warehouse.id}/inventory/${product.id}`, 200, {
      method: "PUT", session: co, body: { quantity, reason: "UR04: khởi tạo tồn" },
    });
    products.push(product);
  }
  return { co, warehouse, products };
}
const ur04Movements = (productIds, type) => api.rows(
  "SELECT product_id,movement_type,delta_on_hand,delta_reserved,reference_id FROM inventory_movements WHERE product_id = ANY($1::uuid[]) AND movement_type::text=$2",
  [productIds, type],
);

test("UR04-TC-01 xác nhận đơn khi tồn khả dụng đúng bằng nhu cầu", async (t) => {
  const { co, warehouse, products: [product] } = await ur04Stock([9]);
  const first = await ur04Order(co, [{ product_id: product.id, quantity: 4 }]);
  await api.post(`/orders/${first.id}/confirm`, co, { warehouse_id: warehouse.id }, 200);
  const second = await ur04Order(co, [{ product_id: product.id, quantity: 5 }]);
  const availability = await api.get(`/orders/${second.id}/availability`, co);
  const row = availability.warehouses.find((w) => w.warehouse_id === warehouse.id);
  const before = await api.stock(warehouse.id, product.id);
  const saved = await api.post(`/orders/${second.id}/confirm`, co, { warehouse_id: warehouse.id }, 200);
  const after = await api.stock(warehouse.id, product.id);
  const allocations = await api.rows("SELECT id FROM allocations WHERE order_id=$1", [second.id]);
  const tasks = await api.rows("SELECT wt.id,wt.status::text FROM warehouse_tasks wt JOIN allocations a ON a.id=wt.allocation_id WHERE a.order_id=$1", [second.id]);
  const reserve = (await ur04Movements([product.id], "RESERVE")).filter((m) => m.reference_id === allocations[0].id);
  const deduct = await ur04Movements([product.id], "DEDUCT");
  const audit = await api.rows("SELECT action FROM audit_logs WHERE entity_id=$1 AND action='ORDER_CONFIRMED'", [second.id]);
  t.diagnostic(JSON.stringify({ availability: row, before, after, order: saved.status, allocations: allocations.length, tasks: tasks.map((x) => x.status), reserve: reserve.map((m) => m.delta_reserved), deduct: deduct.length, audit: audit.length }));
  assert.equal(row.status, "ENOUGH");
  assert.equal(before.quantity, 9);
  assert.equal(before.reserved_quantity, 4);
  assert.equal(saved.status, "CONFIRMED");
  assert.equal(allocations.length, 1);
  assert.equal(tasks.length, 1);
  assert.equal(after.quantity, 9);
  assert.equal(after.reserved_quantity, 9);
  assert.deepEqual(reserve.map((m) => m.delta_reserved), [5]);
  assert.equal(deduct.length, 0);
  assert.equal(audit.length, 1);
});

test("UR04-TC-02 đơn nhiều dòng thiếu một SKU thì không giữ dòng nào", async (t) => {
  const { co, warehouse, products: [a, b] } = await ur04Stock([5, 2]);
  const order = await ur04Order(co, [{ product_id: a.id, quantity: 3 }, { product_id: b.id, quantity: 3 }]);
  const beforeA = await api.stock(warehouse.id, a.id);
  const beforeB = await api.stock(warehouse.id, b.id);
  const availability = await api.get(`/orders/${order.id}/availability`, co);
  const row = availability.warehouses.find((w) => w.warehouse_id === warehouse.id);
  const denied = await api.send(`/orders/${order.id}/confirm`, { method: "POST", session: co, body: { warehouse_id: warehouse.id } });
  const saved = await api.get(`/orders/${order.id}`, co);
  const allocations = await api.rows("SELECT id FROM allocations WHERE order_id=$1", [order.id]);
  const reserve = await ur04Movements([a.id, b.id], "RESERVE");
  const audit = await api.rows("SELECT action FROM audit_logs WHERE entity_id=$1 AND action='ORDER_CONFIRMED'", [order.id]);
  t.diagnostic(JSON.stringify({ availability: row, confirm: [denied.status, denied.data?.code], order: saved.status, allocations: allocations.length, afterA: await api.stock(warehouse.id, a.id), afterB: await api.stock(warehouse.id, b.id), reserve: reserve.length, audit: audit.length }));
  assert.equal(row.status, "SHORTAGE");
  assert.equal(denied.status, 409);
  assert.equal(saved.status, "DRAFT");
  assert.equal(allocations.length, 0);
  assert.deepEqual(await api.stock(warehouse.id, a.id), beforeA);
  assert.deepEqual(await api.stock(warehouse.id, b.id), beforeB);
  assert.equal(reserve.length, 0);
  assert.equal(audit.length, 0);
});
