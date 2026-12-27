// Kịch bản tái hiện: lịch trống trở lại (huỷ đơn) nhưng cảnh báo tìm kiếm đã lưu không báo NTF-014.
// Cách chạy: node repro_saved_search.mjs <base_url> <db_container>
import { approve, createBooking, login, must, psql, scalar, todayUtc } from "./gl.mjs";

const [base, db] = process.argv.slice(2);
const ITEM = 4; // Bếp du lịch của lan@
const [from, to] = [todayUtc(20), todayUtc(21)];

const owner = await login(base, "lan@gearloop.local");
const huy = await login(base, "huy@gearloop.local");
const an = await login(base, "an@gearloop.local");

const ntf014 = () => scalar(db, `SELECT count(*) FROM "Notification" n JOIN "User" u ON u.id = n."userId" WHERE u.email = 'an@gearloop.local' AND n.code = 'NTF-014' AND n."itemId" = ${ITEM};`);

console.log(`=== 1. huy@ đặt thiết bị #${ITEM} ngày ${from} → ${to}, lan@ duyệt (lịch bị giữ)`);
const b = must(await createBooking(huy, ITEM, from, to));
must(await approve(owner, b.id));

console.log("=== 2. an@ lưu cảnh báo đúng khoảng ngày đó");
const alert = must(await an.post("/api/saved-search-alerts", { query: "Bếp du lịch", fromDate: from, toDate: to, consentAccepted: true }), 201);
console.log(`   cảnh báo #${alert.id}; NTF-014 hiện có: ${ntf014()}`);

console.log("=== 3. huy@ huỷ đơn, lịch trở lại FREE");
must(await huy.post(`/api/bookings/${b.id}/cancel`, { reason: "Đổi kế hoạch" }));
console.log(psql(db, `SELECT date, kind FROM "CalendarDay" WHERE "itemId" = ${ITEM} AND date BETWEEN '${from}' AND '${to}' ORDER BY date;`));
const after = ntf014();
console.log(`   NTF-014 sau khi huỷ: ${after}`);

console.log("=== 4. Đối chứng: lan@ sửa mô tả tin (có gọi khớp cảnh báo)");
must(await owner.patch(`/api/items/${ITEM}`, { description: "Bếp du lịch kèm bình gas, đã kiểm tra van." }));
console.log(`   NTF-014 sau khi sửa tin: ${ntf014()}`);

console.log(`KẾT QUẢ: ${after === "1" ? "PASS (có NTF-014 ngay khi lịch trống lại)" : "FAIL (lịch đã FREE nhưng không có NTF-014)"}`);
