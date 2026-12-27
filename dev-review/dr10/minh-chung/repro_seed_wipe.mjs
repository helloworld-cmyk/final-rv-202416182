// Kịch bản: tin đăng do chủ đồ tạo còn hay mất sau khi app khởi động lại,
// khi hệ thống chưa có booking, sổ cọc hay audit log nào.
// Cách chạy: node repro_seed_wipe.mjs <base_url> <db_container> -- <lệnh compose...>
import { execFileSync } from "node:child_process";
import { login, must, psql, scalar, todayUtc } from "./gl.mjs";

const [base, db, , ...compose] = process.argv.slice(2);
const docker = (...args) => execFileSync("docker", [...compose, ...args], { stdio: "pipe", encoding: "utf8" });

async function waitReady() {
  for (let i = 0; i < 90; i++) {
    try {
      if ((await fetch(`${base}/api/health`)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error("App không sẵn sàng");
}

const snapshot = () =>
  psql(db, `SELECT (SELECT string_agg(id || ': ' || title, ' | ' ORDER BY id) FROM "Item") AS items,
  (SELECT count(*) FROM "Booking") AS bookings,
  (SELECT count(*) FROM "DepositLedger") AS ledger, (SELECT count(*) FROM "AuditLog") AS audits;`);

async function createData(label) {
  const mai = await login(base, "mai@gearloop.local");
  const item = must(await mai.post("/api/items", {
    title: `Máy chiếu mini ${label}`, description: "Tin do chủ đồ đăng", condition: "Mới", categoryId: Number(scalar(db, 'SELECT min(id) FROM "Category";')),
    replacementValueVnd: 4_000_000, pricePerDayVnd: 100_000, depositPercent: 30,
    photoUrls: ["https://example.com/may-chieu.jpg"],
    availabilityRanges: [{ startDate: todayUtc(1), endDate: todayUtc(10) }],
  }));
  return item.id;
}

await waitReady();
let step = 0;
for (const [name, restart] of [
  ["docker compose down && up -d   (README.md: \"dừng, GIỮ dữ liệu\")", () => { docker("down"); docker("up", "-d", "--no-build"); }],
  ["docker compose restart app", () => { docker("restart", "app"); }],
]) {
  step += 1;
  const id = await createData(`thử ${step}`);
  console.log(`=== ${step}. Chủ đồ đăng tin #${id}, chưa có booking nào`);
  console.log(snapshot());
  console.log(`--- chạy: ${name}`);
  restart();
  await waitReady();
  console.log(snapshot());
  const kept = psql(db, `SELECT count(*) FROM "Item" WHERE title = 'Máy chiếu mini thử ${step}';`).split("\n")[2].trim();
  console.log(`KẾT QUẢ: ${kept === "1" ? "PASS (tin còn)" : "FAIL (tin vừa đăng đã mất)"}`);
}
console.log(docker("logs", "--tail", "12", "app").split("\n").filter((l) => /seed|Xoá|Skip/i.test(l)).join("\n"));
