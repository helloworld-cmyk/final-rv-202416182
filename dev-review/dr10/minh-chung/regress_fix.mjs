// Hồi quy các chức năng liên quan trên bản đã sửa (gl-fix). Chạy SAU repro_double_pickup.mjs.
// Cách chạy: node regress_fix.mjs <base_url> <db_container> <app_container> -- <lệnh compose...>
import { execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import * as gl from "./gl.mjs";

const [base, db, app, , ...compose] = process.argv.slice(2);
const results = [];
const check = (name, ok, detail) => {
  results.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
};
const status = (id) => gl.scalar(db, `SELECT status FROM "Booking" WHERE id = ${id};`);
const ledger = (id) =>
  gl.scalar(db, `SELECT coalesce(string_agg(type || ' ' || "amountVnd", ', ' ORDER BY id), '') FROM "DepositLedger" WHERE "bookingId" = ${id};`);
const freeDay = (itemId, after) =>
  gl.scalar(db, `SELECT min(date) FROM "CalendarDay" WHERE "itemId" = ${itemId} AND kind = 'FREE' AND date > CURRENT_DATE + ${after};`);

const [admin, mai, lan, an, linh, huy] = await Promise.all(
  ["admin", "mai", "lan", "an", "linh", "huy"].map((name) => gl.login(base, `${name}@gearloop.local`)),
);

// Biên bản trả có hạng mục đầu "Có vấn đề" (điều kiện để mở khiếu nại).
async function giveBackDamaged(owner, renter, id) {
  const otc = (await gl.handover(renter, id)).handoverOtc.return.counterpartyCode;
  const detail = await gl.handover(owner, id);
  const photoUrl = await owner.upload(id, "RETURN");
  const entries = detail.checklistTemplate.map((item, index) => ({
    checklistItemId: item.id,
    state: index === 0 ? "NOT_OK" : "OK",
    ...(index === 0 ? { photoUrl, note: "Trầy vỏ máy khi trả" } : {}),
  }));
  return owner.post(`/api/bookings/${id}/return`, { otcCode: otc, capturedAt: new Date().toISOString(), entries });
}

async function returnedBooking(renter, owner, itemId, after, giveBack = gl.giveBack) {
  const b = gl.must(await gl.createBooking(renter, itemId, freeDay(itemId, after)));
  gl.must(await gl.approve(owner, b.id));
  gl.must(await gl.pickup(owner, renter, b.id));
  gl.must(await giveBack(owner, renter, b.id));
  return { id: b.id, depositVnd: b.depositVnd };
}

// 1. Sau khi lượt trước được ghi nhận trả, lượt sau nhận đồ bình thường.
const linhBooking = Number(gl.scalar(db, `SELECT id FROM "Booking" WHERE "itemId" = 3 AND status = 'PICKED_UP';`));
const huyBooking = Number(gl.scalar(db, `SELECT id FROM "Booking" WHERE "itemId" = 3 AND status = 'APPROVED';`));
gl.must(await gl.giveBack(lan, linh, linhBooking));
const late = await gl.pickup(lan, huy, huyBooking);
check("Nhận đồ lượt sau khi lượt trước đã trả", late.status === 200 && status(huyBooking) === "PICKED_UP", `HTTP ${late.status}`);

// 2. Đơn có khiếu nại mở trong hạn không bị tự nhả; Admin vẫn phân xử được.
const claimed = await returnedBooking(an, mai, 2, 3, giveBackDamaged);
const entry = (await gl.handover(mai, claimed.id)).returnReport.entries[0].id;
const claim = gl.must(await mai.post("/api/claims", { bookingId: claimed.id, conditionReportEntryId: entry, amountRequestedVnd: 500_000, reason: "Trầy vỏ máy khi trả" }));
gl.backdateReturn(db, claimed.id, 49);
// 3. Đơn chưa đủ 48 giờ.
const early = await returnedBooking(an, mai, 1, 3);
gl.backdateReturn(db, early.id, 47);
// Đối chứng: đơn quá hạn, không khiếu nại, phải được nhả trong cùng khoảng chờ.
const due = await returnedBooking(an, mai, 1, 3);
gl.backdateReturn(db, due.id, 49);
// 4. Huỷ đơn trước khi nhận đồ.
const cancelled = gl.must(await gl.createBooking(huy, 4, freeDay(4, 3)));
gl.must(await gl.approve(lan, cancelled.id));
const cancel = await huy.post(`/api/bookings/${cancelled.id}/cancel`, { reason: "Đổi kế hoạch" });

console.log("(chờ 75 giây cho ít nhất một lượt lịch)");
await sleep(75_000);

check("Đối chứng: đơn 49 giờ không khiếu nại được tự nhả", status(due.id) === "CLOSED" && ledger(due.id) === `DEPOSIT_HELD ${due.depositVnd}, RELEASE ${due.depositVnd}`, `${status(due.id)}; ${ledger(due.id)}`);
check("Đơn đang khiếu nại không bị tự nhả sau 48h", !["CLOSED"].includes(status(claimed.id)) && !ledger(claimed.id).includes("RELEASE"), `${status(claimed.id)}; ${ledger(claimed.id)}`);
gl.must(await admin.post(`/api/admin/claims/${claim.id}/review`));
gl.must(await admin.post(`/api/admin/claims/${claim.id}/resolve`, { reason: "Có ảnh vết trầy trong biên bản trả", amountAwardedVnd: 500_000 }));
check("Phân xử: DEDUCT + RELEASE đúng bằng cọc", status(claimed.id) === "RESOLVED" && ledger(claimed.id) === `DEPOSIT_HELD ${claimed.depositVnd}, DEDUCT 500000, RELEASE ${claimed.depositVnd - 500_000}`, `${status(claimed.id)}; ${ledger(claimed.id)}`);
check("Đơn mới 47 giờ vẫn giữ cọc", status(early.id) === "RETURNED" && ledger(early.id) === `DEPOSIT_HELD ${early.depositVnd}`, `${status(early.id)}; ${ledger(early.id)}`);
check("Huỷ đơn: CANCELLED và hoàn đủ cọc", cancel.status === 200 && status(cancelled.id) === "CANCELLED" && ledger(cancelled.id) === `DEPOSIT_HELD ${cancelled.depositVnd}, RELEASE ${cancelled.depositVnd}`, `HTTP ${cancel.status}; ${ledger(cancelled.id)}`);
const cron = await an.get("/api/cron/deposits");
check("Route cron giữ nguyên hành vi (thiếu CRON_SECRET → 500)", cron.status === 500, `HTTP ${cron.status}`);
const doubles = gl.scalar(db, `SELECT count(*) FROM (SELECT "bookingId" FROM "DepositLedger" WHERE type = 'RELEASE' GROUP BY 1 HAVING count(*) > 1) t;`);
check("Không đơn nào có hai bút toán RELEASE", doubles === "0", `${doubles} đơn`);

// 5. Khởi động lại khi đã có booking: dữ liệu giữ nguyên.
const before = gl.scalar(db, `SELECT (SELECT count(*) FROM "Booking") || '/' || (SELECT max(id) FROM "Item") || '/' || (SELECT count(*) FROM "DepositLedger");`);
execFileSync("docker", [...compose, "restart", "app"], { stdio: "pipe" });
for (let i = 0; i < 60; i++) {
  try {
    if ((await fetch(`${base}/api/health`)).ok) break;
  } catch {}
  await sleep(1000);
}
const after = gl.scalar(db, `SELECT (SELECT count(*) FROM "Booking") || '/' || (SELECT max(id) FROM "Item") || '/' || (SELECT count(*) FROM "DepositLedger");`);
const boot = execFileSync("sh", ["-c", `docker logs --since 90s ${app} 2>&1`], { encoding: "utf8" });
check("Khởi động lại giữ nguyên dữ liệu (seed bỏ qua)", before === after && boot.includes("Skip seed"), `booking/item/ledger ${before} → ${after}`);

console.log(`\nKẾT QUẢ: ${results.filter(Boolean).length}/${results.length} PASS`);
