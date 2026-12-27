// Chạy: chép vào tests/ của bản v2.0.0, rồi
// DATABASE_URL=postgres://<user>:<mật khẩu>@localhost:<cổng>/gearloop_test npx vitest run tests/pr350-mot-don-lech.test.ts
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { approveBookingRequest, createBookingRequest } from "../src/server/services/booking.service";
import { settleDueDeposits } from "../src/server/services/deposit-history.service";
import { requireTestDatabaseUrl } from "./helpers/test-database";

// DR08 / PR #350: một đơn có sổ cọc lệch thì các đơn đến hạn còn lại có được tất toán không.
const schema = `dr08_${randomUUID().replaceAll("-", "")}`;
let admin: PrismaClient;
let db: PrismaClient;
let ownerId: number;
let renterId: number;
let itemId: number;
const utcDate = (d: string) => new Date(`${d}T00:00:00.000Z`);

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
      { key: "claim_window_hours", value: "48" },
    ],
  });
  const mk = async (email: string, role: "OWNER" | "RENTER") =>
    (await db.user.create({ data: { email, passwordHash: "unused", fullName: email, role } })).id;
  ownerId = await mk("owner@dr08.test", "OWNER");
  renterId = await mk("renter@dr08.test", "RENTER");
  const categoryId = (await db.category.create({ data: { name: "DR08" } })).id;
  itemId = (
    await db.item.create({
      data: {
        ownerId,
        categoryId,
        title: "Lều",
        replacementValueVnd: 2_000_000,
        status: "ACTIVE",
        rateTiers: { create: [{ minDays: 1, maxDays: null, pricePerDayVnd: 100_000 }] },
        depositPolicy: { create: { percent: 30 } },
      },
    })
  ).id;
  await db.calendarDay.createMany({
    data: ["01", "02", "03", "04", "05", "06"].map((d) => ({ itemId, date: utcDate(`2030-08-${d}`), kind: "FREE" as const })),
  });
}, 30_000);

afterAll(async () => {
  await db?.$disconnect();
  if (admin) {
    await admin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await admin.$disconnect();
  }
});

async function returnedBooking(day: string) {
  const b = await createBookingRequest(
    { id: renterId, role: "RENTER" },
    { itemId, startDate: day, endDate: day },
    { db, todayUtc: "2030-07-01" },
  );
  await approveBookingRequest({ id: ownerId, role: "OWNER" }, b.id, { db });
  await db.booking.update({ where: { id: b.id }, data: { status: "PICKED_UP" } });
  await db.booking.update({ where: { id: b.id }, data: { status: "RETURNED" } });
  return b.id;
}

describe("PR #350 · một đơn lệch sổ cọc chặn cả mẻ tất toán", () => {
  it("đơn đến hạn phía sau không được RELEASE", async () => {
    const broken = await returnedBooking("2030-08-01");
    const healthy = await returnedBooking("2030-08-03");
    // Làm lệch sổ cọc của đơn đầu (bút toán thừa 1.000đ, sổ cái chỉ cho ghi thêm).
    await db.depositLedger.create({
      data: { bookingId: broken, type: "RELEASE", amountVnd: 1_000, eventKey: "dr08:lech", reason: "lệch" },
    });
    const later = new Date(Date.now() + 72 * 60 * 60 * 1000);
    for (const run of [1, 2]) {
      const outcome = await settleDueDeposits({ now: later, dbClient: db }).then(
        (r) => JSON.stringify(r),
        (e: { code?: string }) => `throw ${e.code}`,
      );
      const rows = await db.booking.findMany({
        where: { id: { in: [broken, healthy] } },
        orderBy: { id: "asc" },
        select: { id: true, status: true, ledgerEntries: { select: { type: true, amountVnd: true }, orderBy: { id: "asc" } } },
      });
      console.log(`lần ${run}: ${outcome}`, JSON.stringify(rows));
    }
    const h = await db.booking.findUniqueOrThrow({ where: { id: healthy } });
    expect(h.status).toBe("RETURNED");
  });
});
