// Kiểm chứng ba lỗi DR07 báo (B2 mốc chụp ảnh, B3 lọc ngày sai, B4 mã lỗi đặt trùng).
// Cách chạy: node repro_dr07.mjs <base_url> <db_container>
import { approve, createBooking, handover, login, must, scalar, show, todayUtc } from "./gl.mjs";

const [base, db] = process.argv.slice(2);
// Chọn các ngày còn FREE của thiết bị #2 để chạy lại được nhiều lần.
const freeDays = scalar(db, `SELECT date FROM "CalendarDay" WHERE "itemId" = 2 AND kind = 'FREE' AND date > CURRENT_DATE + 20 ORDER BY date LIMIT 11;`).split("\n");
const mai = await login(base, "mai@gearloop.local");
const an = await login(base, "an@gearloop.local");
const linh = await login(base, "linh@gearloop.local");
const huy = await login(base, "huy@gearloop.local");

console.log("=== B2. Biên bản nhận đồ với thời điểm chụp ảnh năm 2020");
const old = "2020-01-01T08:00:00.000Z";
const b = must(await createBooking(an, 2, freeDays[0]));
must(await approve(mai, b.id));
const form = new FormData();
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
form.set("file", new Blob([png], { type: "image/png" }), "anh.png");
form.set("bookingId", String(b.id));
form.set("phase", "PICKUP");
form.set("capturedAt", old);
const up = must(await an.request("/api/uploads/condition-photos", { method: "POST", body: form }));
const detail = await handover(an, b.id);
const otc = (await handover(mai, b.id)).handoverOtc.pickup.counterpartyCode;
const res = await an.post(`/api/bookings/${b.id}/pickup`, {
  otcCode: otc,
  capturedAt: old,
  entries: detail.checklistTemplate.map((t, i) => ({ checklistItemId: t.id, state: "OK", ...(i === 0 ? { photoUrl: up.url } : {}) })),
});
console.log(`   POST /api/bookings/${b.id}/pickup → HTTP ${res.status}`);
console.log(`   GET handover: pickupReport.capturedAt = ${(await handover(mai, b.id)).pickupReport?.capturedAt}`);
console.log(`   đơn tạo lúc (DB): ${scalar(db, `SELECT "createdAt" FROM "Booking" WHERE id = ${b.id};`)}`);

console.log("=== B3. Trang /items (HTML server trả về): không lọc, rồi khoảng ngày sai");
for (const query of ["", `?from=${todayUtc(11)}&to=${todayUtc(10)}`, `?from=2020-01-01&to=${todayUtc(11)}`]) {
  const html = (await fetch(`${base}/items${query}`).then((r) => r.text())).replace(/<script[\s\S]*?<\/script>/g, "");
  const ids = [...new Set([...html.matchAll(/href="\/items\/(\d+)"/g)].map((m) => Number(m[1])))].sort((x, y) => x - y);
  const alert = html.match(/role="alert"[\s\S]*?<p[\s][^>]*>([^<]*)</)?.[1] ?? "(không)";
  console.log(`   /items${query}\n      tin trong danh sách: #${ids.join(" #")}; thông báo lỗi: ${alert}`);
}

console.log("=== B4. Hai renter đặt cùng thiết bị cùng ngày, gửi song song (10 lượt)");
const codes = {};
for (let i = 0; i < 10; i++) {
  const day = freeDays[i + 1];
  const results = await Promise.all([createBooking(linh, 2, day), createBooking(huy, 2, day)]);
  for (const r of results) {
    const key = r.status === 200 ? "200" : `${r.status} ${r.body.code}`;
    codes[key] = (codes[key] ?? 0) + 1;
  }
  if (i === 0) console.log(`   lượt 1: ${results.map((r) => show(r).slice(0, 80)).join("\n            ")}`);
}
console.log(`   tổng 20 yêu cầu: ${JSON.stringify(codes)}`);
