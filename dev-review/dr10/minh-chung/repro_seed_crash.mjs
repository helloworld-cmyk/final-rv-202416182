// Kịch bản: người thuê lưu một cảnh báo tìm kiếm trên bản cài mới (chưa có booking), sau đó app khởi động lại.
// Cách chạy (stack phải mới, chưa có booking/audit):
//   node repro_seed_crash.mjs <base_url> <db_container> <app_container> -- <lệnh compose...>
import { execFileSync, spawnSync } from "node:child_process";
import { login, must, psql, todayUtc } from "./gl.mjs";

const [base, db, app, , ...compose] = process.argv.slice(2);
const docker = (...args) => execFileSync("docker", args, { stdio: "pipe", encoding: "utf8" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function health() {
  try {
    return (await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(2000) })).status;
  } catch {
    return "không kết nối được";
  }
}

async function waitSettled() {
  // Chờ đến khi app trả lời, hoặc container dừng hẳn.
  for (let i = 0; i < 90; i++) {
    if ((await health()) === 200) return;
    const state = docker("inspect", "-f", "{{.State.Status}}", app).trim();
    if (state === "exited") return;
    await sleep(1000);
  }
}

const counts = () =>
  psql(db, `SELECT (SELECT count(*) FROM "SavedSearchAlert") AS alerts, (SELECT count(*) FROM "Booking") AS bookings,
  (SELECT count(*) FROM "DepositLedger") AS ledger, (SELECT count(*) FROM "AuditLog") AS audits, (SELECT count(*) FROM "Item") AS items;`);

await waitSettled();
console.log("=== 1. an@ lưu một cảnh báo tìm kiếm (thao tác bình thường, US-014)");
const an = await login(base, "an@gearloop.local");
must(await an.post("/api/saved-search-alerts", { query: "lều", fromDate: todayUtc(1), toDate: todayUtc(2), consentAccepted: true }), 201);
console.log(counts());

const since = new Date().toISOString();
for (const [i, args] of [["restart", "app"], ["up", "-d", "--no-build"]].entries()) {
  console.log(`=== ${i + 2}. docker compose ${args.join(" ")}`);
  docker(...compose, ...args);
  await sleep(3000);
  await waitSettled();
  console.log(`   container app: ${docker("inspect", "-f", "{{.State.Status}} (mã thoát {{.State.ExitCode}})", app).trim()}; GET /api/health: ${await health()}`);
}

console.log("=== 4. Log khởi động (từ sau bước 2, 9 dòng cuối liên quan)");
const logs = spawnSync("sh", ["-c", `docker logs --since ${since} ${app} 2>&1`], { encoding: "utf8" }).stdout;
console.log(logs.split("\n").filter((l) => /Xoá dữ liệu|Skip seed|Seed|Foreign key|invocation|seed\.ts:|code:|Ready|scheduler/.test(l)).slice(-9).join("\n"));
console.log(counts());

const ok = (await health()) === 200;
console.log(`KẾT QUẢ: ${ok ? "PASS (app khởi động lại được)" : "FAIL (app không khởi động được sau khi khởi động lại)"}`);
