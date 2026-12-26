
// ===== UR04 — ca do reviewer bổ sung =====
const ur04Line = async (context) => (await get(`/reconciliation/orders/${context.ids.order}`, context.coordinator)).lots[0].lines[0];
const ur04Returns = (context) => rows(
  "SELECT delta_on_hand,delta_reserved FROM inventory_movements WHERE warehouse_id=$1 AND product_id=$2 AND movement_type='RETURN'",
  [context.ids.warehouse, context.ids.product],
);
const ur04Receipts = (attempt) => rows("SELECT id FROM return_receipts WHERE delivery_attempt_id=$1", [attempt]);

test("UR04-TC-06 nhận hoàn đủ số ngoài kho, gửi lại cùng khóa không cộng lặp", async (t) => {
  const context = await makeHandedOverLot({ quantity: 3, onHandAfterHandover: 5 });
  const result = await recordResult(context, 0);
  assert.equal(result.status, 201);
  const attempt = result.data.delivery_attempt_id;
  const before = await stock(context.ids.warehouse, context.ids.product);
  const key = "UR04-return-" + randomUUID();
  const payload = { eligible_quantity: 1, damaged_quantity: 2, damage_reason: "UR04: vỡ bao bì" };
  const first = await recordReturn(context, attempt, key, payload);
  const retry = await recordReturn(context, attempt, key, payload);
  const after = await stock(context.ids.warehouse, context.ids.product);
  const movements = await ur04Returns(context);
  const receipts = await ur04Receipts(attempt);
  const line = await ur04Line(context);
  t.diagnostic(JSON.stringify({ first: first.status, retry: retry.status, sameReceipt: first.data.return_receipt_id === retry.data.return_receipt_id, receipts: receipts.length, before, after, movements, line }));
  assert.equal(first.status, 201);
  assert.ok([200, 201].includes(retry.status));
  assert.equal(first.data.return_receipt_id, retry.data.return_receipt_id);
  assert.equal(receipts.length, 1);
  assert.equal(after.quantity, before.quantity + 1);
  assert.equal(after.reserved_quantity, before.reserved_quantity);
  assert.deepEqual(movements, [{ delta_on_hand: 1, delta_reserved: 0 }]);
  assert.equal(line.returned_total_quantity, 3);
  assert.equal(line.returned_eligible_quantity, 1);
  assert.equal(line.returned_damaged_quantity, 2);
  assert.equal(line.outside_warehouse_quantity, 0);
});

test("UR04-TC-07 biên số lượng giao 0, 2, -1, 3 trên lô giao 2", async (t) => {
  const seen = [];
  for (const delivered of [0, 2, -1, 3]) {
    const context = await makeHandedOverLot({ quantity: 2, onHandAfterHandover: 6 });
    const before = await stock(context.ids.warehouse, context.ids.product);
    const response = await recordResult(context, delivered);
    const attempts = (await rows("SELECT id FROM delivery_attempts WHERE carrier_shipment_id=$1", [context.ids.shipment])).length;
    const after = await stock(context.ids.warehouse, context.ids.product);
    const movements = (await ur04Returns(context)).length;
    const receipts = (await rows("SELECT r.id FROM return_receipts r JOIN delivery_attempts d ON d.id=r.delivery_attempt_id WHERE d.carrier_shipment_id=$1", [context.ids.shipment])).length;
    seen.push({ delivered, status: response.status, outcome: response.data?.outcome ?? response.data?.code, attempts, stockUnchanged: JSON.stringify(before) === JSON.stringify(after), movements, receipts });
  }
  t.diagnostic(JSON.stringify(seen));
  const [zero, full, negative, over] = seen;
  assert.deepEqual([zero.status, zero.outcome, zero.attempts], [201, "FAILED", 1]);
  assert.deepEqual([full.status, full.outcome, full.attempts], [201, "DELIVERED", 1]);
  for (const bad of [negative, over]) {
    assert.ok([400, 409, 422].includes(bad.status));
    assert.equal(bad.attempts, 0);
  }
  for (const entry of seen) assert.deepEqual([entry.stockUnchanged, entry.movements, entry.receipts], [true, 0, 0]);
});

test("UR04-TC-08 hàng hỏng bắt buộc có lý do", async (t) => {
  const context = await makeHandedOverLot({ quantity: 1, onHandAfterHandover: 6 });
  const result = await recordResult(context, 0);
  assert.equal(result.status, 201);
  const attempt = result.data.delivery_attempt_id;
  const before = await stock(context.ids.warehouse, context.ids.product);
  const audit = async () => (await rows("SELECT id FROM audit_logs WHERE actor_id=$1 AND after_state->>'return_receipt_id' IS NOT NULL AND after_state::text LIKE $2", [context.staff.id, "%" + context.ids.allocationItem + "%"])).length;
  const send1 = (line) => recordReturn(context, attempt, "UR04-" + randomUUID(), { eligible_quantity: 0, damaged_quantity: 1, ...line });
  const state = async () => ({ receipts: (await ur04Receipts(attempt)).length, movements: (await ur04Returns(context)).length, audit: await audit(), onHand: (await stock(context.ids.warehouse, context.ids.product)).quantity, outside: (await ur04Line(context)).outside_warehouse_quantity });
  const missing = await send1({});
  const afterMissing = await state();
  const blank = await send1({ damage_reason: "   " });
  const afterBlank = await state();
  const valid = await send1({ damage_reason: "UR04: vỡ bao bì" });
  const afterValid = await state();
  const line = await ur04Line(context);
  const saved = line.return_receipts.map((receipt) => receipt.damage_reason);
  const after = await stock(context.ids.warehouse, context.ids.product);
  t.diagnostic(JSON.stringify({ missing: [missing.status, missing.data?.code], afterMissing, blank: [blank.status, blank.data?.code], afterBlank, valid: valid.status, afterValid, savedReason: saved, delivered: line.delivered_quantity, damaged: line.returned_damaged_quantity }));
  for (const [response, snapshot] of [[missing, afterMissing], [blank, afterBlank]]) {
    assert.ok([400, 422].includes(response.status));
    assert.deepEqual(snapshot, { receipts: 0, movements: 0, audit: 0, onHand: 6, outside: 1 });
  }
  assert.equal(valid.status, 201);
  assert.deepEqual(afterValid, { receipts: 1, movements: 0, audit: 1, onHand: 6, outside: 0 });
  assert.equal(line.returned_damaged_quantity, 1);
  assert.deepEqual(saved, ["UR04: vỡ bao bì"]);
  assert.equal(after.reserved_quantity, before.reserved_quantity);
});
