// DR10/DR11 · Cọc không tự hoàn sau 48 giờ trên bản chạy bằng Docker Compose.
// Cách chạy: node repro_autorelease.mjs <base_url> <db_container> <app_container> [giây_chờ]
// Kịch bản chạy y hệt cho bản giao nộp (gl-bug) và bản đã sửa (gl-fix).
import { execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import * as gl from "./gl.mjs";

const [base, db, app, waitArg = "150"] = process.argv.slice(2);
const step = (title) => console.log(`\n=== ${title}`);

const renter = await gl.login(base, "an@gearloop.local");
const owner = await gl.login(base, "mai@gearloop.local");

step("1. an@ thuê thiết bị #1 của mai@, mai@ duyệt, giao đồ rồi nhận lại");
const item = gl.must(await renter.get("/api/items/1"));
const day = item.availabilityWindows[0].from;
const booking = gl.must(await gl.createBooking(renter, 1, day));
const id = booking.id;
gl.must(await gl.approve(owner, id));
gl.must(await gl.pickup(owner, renter, id));
const returned = gl.must(await gl.giveBack(owner, renter, id));
console.log(`booking #${id}, ngày thuê ${day}, trạng thái ${returned.booking.status}, hạn tự hoàn ${returned.booking.autoReleaseDeadlineAt}`);
console.log(gl.bookingState(db, id));

step("2. Giả lập 49 giờ trôi qua (lùi returnedAt trong DB thử nghiệm)");
gl.backdateReturn(db, id, 49);
console.log(gl.bookingState(db, id));

step(`3. Chờ ${waitArg} giây, không ai gọi gì (vercel.json đặt lịch mỗi phút)`);
await sleep(Number(waitArg) * 1000);
console.log(gl.bookingState(db, id));

step("4. Người thuê mở lịch sử cọc (GET /deposits)");
const res = await fetch(`${base}/deposits`, { headers: { cookie: [...renter.jar].map(([k, v]) => `${k}=${v}`).join("; ") } });
const text = (await res.text())
  .replace(/<script[\s\S]*?<\/script>/g, "")
  .replace(/<!--.*?-->/g, "")
  .replace(/<[^>]+>/g, " ")
  .replace(/\s+/g, " ");
const at = text.indexOf(`Lượt thuê #${id}`);
console.log(`HTTP ${res.status} | ${text.slice(at, at + 160)}`);
console.log(gl.bookingState(db, id));

step("5. Gọi thẳng route tất toán GET /api/cron/deposits");
console.log("không có header ->", gl.show(await renter.get("/api/cron/deposits")));
console.log("Bearer 40 ký tự ->", gl.show(await renter.get("/api/cron/deposits", { authorization: `Bearer ${"x".repeat(40)}` })));
let secret = "";
try {
  secret = execFileSync("docker", ["exec", app, "printenv", "CRON_SECRET"], { encoding: "utf8" }).trim();
} catch (error) {
  secret = `(không đặt, printenv thoát mã ${error.status})`;
}
console.log(`CRON_SECRET trong container app: ${secret}`);

step("6. Sau hạn 48 giờ: thử mở khiếu nại, rồi thử đánh giá");
const detail = await gl.handover(owner, id);
const entry = detail.returnReport.entries[0].id;
console.log("POST /api/claims ->", gl.show(await owner.post("/api/claims", { bookingId: id, conditionReportEntryId: entry, amountRequestedVnd: 1000, reason: "Kiểm tra hạn khiếu nại" })));
console.log("POST review ->", gl.show(await renter.post(`/api/bookings/${id}/reviews`, { rating: 5, comment: "ok" })));

step("7. Kết luận");
const status = gl.scalar(db, `SELECT status FROM "Booking" WHERE id = ${id}`);
const releases = gl.scalar(db, `SELECT count(*) FROM "DepositLedger" WHERE "bookingId" = ${id} AND type = 'RELEASE'`);
console.log(`Booking #${id}: ${status}, số bút toán RELEASE: ${releases}`);
console.log(status === "CLOSED" && releases === "1"
  ? "KẾT QUẢ: PASS (cọc đã tự hoàn, đơn CLOSED)"
  : "KẾT QUẢ: FAIL (cọc vẫn bị giữ, đơn vẫn RETURNED)");
