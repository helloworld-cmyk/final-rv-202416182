// Chạy: chép vào tests/ của bản v2.0.0, rồi
// DATABASE_URL=postgres://<user>:<mật khẩu>@localhost:<cổng>/gearloop_test npx vitest run tests/pr370-tai-hien.test.ts
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  approveBookingRequest,
  cancelBookingBeforePickup,
  createBookingRequest,
  emergencyCancelBookingByAdmin,
} from "../src/server/services/booking.service";
import { notificationRepository } from "../src/server/repositories/notification.repository";
import { formatNotification } from "../src/lib/notifications";
import { requireTestDatabaseUrl } from "./helpers/test-database";

// DR08: tái hiện các lỗi nghi ngờ của PR #370 trên v2.0.0. Test chỉ ghi lại hành vi thực tế.
const schema = `dr08_${randomUUID().replaceAll("-", "")}`;
const TODAY = "2030-08-01";

let admin: PrismaClient;
let db: PrismaClient;
let adminUserId: number;
let ownerId: number;
let renterId: number;
let itemId: number;

const utcDate = (d: string) => new Date(`${d}T00:00:00.000Z`);
const adminActor = () => ({ id: adminUserId, role: "ADMIN" as const });
const renter = () => ({ id: renterId, role: "RENTER" as const });
const owner = () => ({ id: ownerId, role: "OWNER" as const });

async function approved(startDate: string, endDate: string) {
  const b = await createBookingRequest(renter(), { itemId, startDate, endDate }, { db, todayUtc: TODAY });
  await approveBookingRequest(owner(), b.id, { db });
  return b;
}

beforeAll(async () => {
  const url = requireTestDatabaseUrl();
  admin = new PrismaClient({ datasources: { db: { url: url.toString() } } });
  await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
  url.searchParams.set("schema", schema);
  const migration = spawnSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], {
    env: { ...process.env, DATABASE_URL: url.toString() },
    encoding: "utf8",
  });
  if (migration.status !== 0) throw new Error(migration.stderr);
  db = new PrismaClient({ datasources: { db: { url: url.toString() } } });
  await db.policySetting.createMany({
    data: [
      { key: "deposit_cap_percent", value: "50" },
      { key: "suspension_threshold", value: "3" },
    ],
  });
  const mkUser = async (email: string, fullName: string, role: "ADMIN" | "OWNER" | "RENTER") =>
    (await db.user.create({ data: { email, passwordHash: "unused", fullName, role } })).id;
  adminUserId = await mkUser("admin@dr08.test", "Quản trị viên", "ADMIN");
  ownerId = await mkUser("owner@dr08.test", "Chủ Máy", "OWNER");
  renterId = await mkUser("renter@dr08.test", "Người Thuê", "RENTER");
  const categoryId = (await db.category.create({ data: { name: "Máy ảnh DR08" } })).id;
  itemId = (
    await db.item.create({
      data: {
        ownerId,
        categoryId,
        title: "Sony A7 IV",
        replacementValueVnd: 20_000_000,
        status: "ACTIVE",
        rateTiers: { create: [{ minDays: 1, maxDays: null, pricePerDayVnd: 500_000 }] },
        depositPolicy: { create: { percent: 30 } },
      },
    })
  ).id;
  const days: string[] = [];
  for (let d = 1; d <= 31; d += 1) days.push(`2030-08-${String(d).padStart(2, "0")}`);
  for (let d = 1; d <= 30; d += 1) days.push(`2030-09-${String(d).padStart(2, "0")}`);
  await db.calendarDay.createMany({ data: days.map((d) => ({ itemId, date: utcDate(d), kind: "FREE" as const })) });
}, 30_000);

afterAll(async () => {
  await db?.$disconnect();
  if (admin) {
    await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await admin.$disconnect();
  }
});

describe("PR #370 · Admin hủy khẩn cấp", () => {
  it("thông báo gửi cho hai bên và safetyCategory mặc định", async () => {
    const b = await approved("2030-08-05", "2030-08-06");
    const result = await emergencyCancelBookingByAdmin(
      adminActor(),
      b.id,
      { reason: "Thiết bị lỗi pin, có nguy cơ cháy" },
      { db },
    );
    const vouchers = await db.rentalVoucher.count({ where: { sourceBookingId: b.id } });
    for (const actor of [renter(), owner()]) {
      const records = await notificationRepository.listByUser(actor.id, { limit: 50 }, db);
      const last = records
        .filter((n) => n.bookingId === b.id && ["NTF-005", "NTF-006"].includes(n.code))
        .map(formatNotification);
      console.log(actor.role, JSON.stringify(last.map((n) => [n.code, n.title, n.message])));
    }
    const audit = await db.auditLog.findFirstOrThrow({
      where: { action: "booking.cancel_by_admin", entityId: String(b.id) },
    });
    console.log("voucher rows:", vouchers, "| voucherIssued:", result.voucherIssued);
    console.log("audit.detail:", JSON.stringify(audit.detail));
    expect(vouchers).toBe(0);
  });

  it("faultParty=RENTER có khác faultParty=NONE không", async () => {
    const out: unknown[] = [];
    for (const [start, end, faultParty] of [
      ["2030-08-08", "2030-08-09", "NONE"],
      ["2030-08-11", "2030-08-12", "RENTER"],
    ] as const) {
      const b = await approved(start, end);
      const r = await emergencyCancelBookingByAdmin(
        adminActor(),
        b.id,
        { reason: "Phát hiện gian lận đã xác minh", safetyCategory: "VERIFIED_FRAUD", faultParty },
        { db },
      );
      out.push({ faultParty, refund: r.rentalRefundPolicyVnd, total: b.totalVnd, strike: r.ownerStrikeRecorded, voucher: r.voucherIssued });
    }
    console.log(JSON.stringify(out));
  });
});

describe("PR #370 · Cờ xem xét khóa và mốc 48 giờ", () => {
  it("số dòng owner.suspension_review_required sau 5 lần chủ đồ hủy", async () => {
    const counts: number[] = [];
    for (const start of ["14", "17", "20", "23", "26"]) {
      const b = await approved(`2030-08-${start}`, `2030-08-${start}`);
      const r = await cancelBookingBeforePickup(owner(), b.id, {}, { db });
      counts.push(r.recentOwnerStrikeCount ?? -1);
    }
    const flags = await db.auditLog.findMany({
      where: { action: "owner.suspension_review_required", entityId: String(ownerId) },
      orderBy: { id: "asc" },
    });
    console.log("strike counts:", counts.join(","), "| flag rows:", flags.length);
    console.log(flags.map((f) => JSON.stringify(f.detail)).join("\n"));
  });

  it("mốc 48h tính từ 00:00Z, không phải 00:00 UTC+7", async () => {
    const cases = [
      // startDate, thời điểm hủy (UTC), mốc 48h/0h theo §3.1 (00:00 UTC+7)
      ["2030-09-20", "2030-09-17T17:00:00Z", "còn đúng 48h theo giờ VN → 50%"],
      ["2030-09-24", "2030-09-23T20:00:00Z", "03:00 ngày nhận theo giờ VN, đã qua mốc → 0%"],
    ] as const;
    for (const [start, now, label] of cases) {
      const b = await approved(start, start);
      const r = await cancelBookingBeforePickup(renter(), b.id, {}, { db, now: new Date(now) });
      console.log(label, "| now", now, "| within48h", r.within48h, "| refund", r.rentalRefundPolicyVnd, "/", b.totalVnd);
    }
  });
});
