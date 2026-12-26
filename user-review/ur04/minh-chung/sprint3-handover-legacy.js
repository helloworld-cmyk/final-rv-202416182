
// ===== UR04 — ca do reviewer bổ sung =====
test("UR04-TC-05 tổng thực nhận đúng nhưng lệch theo từng dòng", async (t) => {
  const lot = await carrierLot({ multi: true });
  const before = [await lot.stock()];
  const lines = lot.shipment.lines.map((line) => ({ allocation_item_id: line.allocation_item_id, actual_quantity: line.quantity === 4 ? 5 : 1 }));
  const planned = lot.shipment.lines.map((line) => line.quantity);
  const direct = await api.send(lot.shipmentPath + "/handover", {
    method: "POST", session: lot.co, body: { expected_version: lot.shipment.version, evidence: "UR04", lines },
  });
  const afterDirect = (await api.get(lot.shipmentPath, lot.co)).status;
  const rejected = await api.send(lot.shipmentPath + "/handover-rejections", {
    method: "POST", session: lot.co, body: { expected_version: lot.shipment.version, lines, reason: "UR04: chênh lệch kiểm đếm SKU" },
  });
  const { items: [allocation] } = await api.get(`/fulfillment?order_id=${lot.order.id}`, lot.co);
  const audit = await api.rows("SELECT action FROM audit_logs WHERE entity_id=$1 AND action='CARRIER_HANDOVER_REJECTED'", [lot.shipment.id]);
  t.diagnostic(JSON.stringify({ planned, actual: lines.map((l) => l.actual_quantity), directHandover: [direct.status, direct.data?.code], afterDirect, rejection: [rejected.status, rejected.data?.status], task: allocation.task.status, stockBefore: before[0], stockAfter: await lot.stock(), deduct: (await lot.movement("DEDUCT")).length, returns: (await lot.movement("RETURN")).length, audit: audit.length }));
  assert.equal(direct.status, 409);
  assert.equal(afterDirect, "DRAFT");
  assert.equal(rejected.status, 200);
  assert.equal(rejected.data.status, "DRAFT");
  assert.equal(allocation.task.status, "BLOCKED");
  assert.deepEqual(await lot.stock(), before[0]);
  assert.deepEqual(await lot.movement("DEDUCT"), []);
  assert.deepEqual(await lot.movement("RETURN"), []);
  assert.equal(audit.length, 1);
});
