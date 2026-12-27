// Kịch bản tái hiện: cùng một thiết bị bị hai người thuê nhận đồ (PICKED_UP) cùng lúc.
// Cách chạy: node repro_double_pickup.mjs <base_url> <db_container>
import { approve, createBooking, login, must, pickup, psql, show, todayUtc } from "./gl.mjs";

const [base, db] = process.argv.slice(2);
const ITEM = 3; // Lều cắm trại của lan@

const owner = await login(base, "lan@gearloop.local");
const linh = await login(base, "linh@gearloop.local");
const huy = await login(base, "huy@gearloop.local");

console.log(`=== 1. linh@ đặt thiết bị #${ITEM} cho 10 ngày nữa (${todayUtc(10)} → ${todayUtc(11)}), lan@ duyệt, nhận đồ NGAY HÔM NAY (${todayUtc()})`);
const a = must(await createBooking(linh, ITEM, todayUtc(10), todayUtc(11)));
must(await approve(owner, a.id));
console.log("   nhận đồ:", show(await pickup(owner, linh, a.id)).slice(0, 90));

console.log(`=== 2. huy@ đặt cùng thiết bị cho hôm nay (${todayUtc()} → ${todayUtc(1)}), lan@ duyệt, nhận đồ`);
const b = must(await createBooking(huy, ITEM, todayUtc(), todayUtc(1)));
must(await approve(owner, b.id));
const second = await pickup(owner, huy, b.id);
console.log("   nhận đồ:", show(second).slice(0, 160));

console.log("=== 3. Trạng thái trong DB");
console.log(psql(db, `SELECT b.id, u.email AS renter, b.status, b."startDate", b."endDate",
  (SELECT date_trunc('second', r."createdAt") FROM "ConditionReport" r WHERE r."bookingId" = b.id AND r.phase = 'PICKUP') AS nhan_do_luc
FROM "Booking" b JOIN "User" u ON u.id = b."renterId" WHERE b."itemId" = ${ITEM} ORDER BY b.id;`));
console.log(psql(db, `SELECT date, kind, "bookingId" FROM "CalendarDay" WHERE "itemId" = ${ITEM} AND date BETWEEN '${todayUtc()}' AND '${todayUtc(12)}' ORDER BY date;`));

const held = psql(db, `SELECT count(*) FROM "Booking" WHERE "itemId" = ${ITEM} AND status = 'PICKED_UP';`);
const n = Number(held.split("\n")[2].trim());
console.log(`KẾT QUẢ: ${n > 1 ? `FAIL (thiết bị #${ITEM} đang PICKED_UP ở ${n} lượt cùng lúc)` : `PASS (chỉ ${n} lượt PICKED_UP, lượt thứ hai bị từ chối HTTP ${second.status})`}`);
