// Kiểm thử tái hiện của DR03/DR04, chạy trên DB test riêng (không thuộc bộ test của nhóm).
import type { Prisma } from "@prisma/client";
import { afterAll, describe, expect, it, vi } from "vitest";
import { parseCreateBookingInput, resolveBookingPricing } from "../src/lib/validation/booking";
import { prisma } from "../src/server/db/client";
import { createBookingRequest } from "../src/server/services/booking.service";
import { openClaim, resolveClaim } from "../src/server/services/claim-review.service";
import { appendDepositEntry } from "../src/server/services/deposit-ledger.service";
import { withDepositBooking } from "./helpers/deposit-booking";

const reason = "Đã đối chiếu hai biên bản và ảnh chụp";

async function seededItem() {
  return prisma.item.findFirstOrThrow({
    where: { owner: { email: "mai@gearloop.local" } },
    orderBy: { id: "asc" },
    include: { rateTiers: true, depositPolicy: true, pickupPoints: true },
  });
}
const renterByEmail = (email: string) => prisma.user.findUniqueOrThrow({ where: { email } });

/** Booking RETURNED có 1 mục RETURN NOT_OK và đã giữ đủ cọc 1.000đ. */
async function returnedWithDamage(tx: Prisma.TransactionClient, bookingId: number, ownerId: number, renterId: number) {
  const b = await tx.booking.update({
    where: { id: bookingId }, data: { status: "RETURNED" },
    select: { item: { select: { category: { select: { checklistItems: { take: 1 } } } } } },
  });
  const [check] = b.item.category.checklistItems;
  await tx.conditionReport.create({ data: { bookingId, reporterId: renterId, phase: "PICKUP" } });
  const ret = await tx.conditionReport.create({ data: { bookingId, reporterId: ownerId, phase: "RETURN" } });
  const entry = await tx.conditionReportEntry.create({ data: {
    reportId: ret.id, checklistItemId: check.id, labelSnapshot: check.label,
    requiredSnapshot: check.required, state: "NOT_OK", note: "Vết xước mới",
  } });
  await appendDepositEntry(tx, { bookingId, type: "DEPOSIT_HELD", amountVnd: 1_000, eventKey: "hold", reason: "Giữ cọc" });
  return entry.id;
}

afterAll(() => prisma.$disconnect());

describe("DR03/DR04 repro", () => {
  it("R1: cọc tính theo giá trị thay thế, không theo giá × ngày × % (AC-005-01, BR-009-01)", async () => {
    const ac = resolveBookingPricing({
      days: 2, rateTiers: [{ minDays: 1, maxDays: null, pricePerDayVnd: 600_000 }],
      replacementValueVnd: 20_000_000, depositPolicyPercent: 30, depositCapPercent: 50,
    })!;
    console.log("R1 số liệu AC-005-01: AC chờ cọc 360.000, code tính", ac.depositVnd);

    const item = await seededItem();
    const renter = await renterByEmail("huy@gearloop.local");
    const start = new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 10);
    const end = new Date(Date.now() + 41 * 86_400_000).toISOString().slice(0, 10);
    const booking = await createBookingRequest({ id: renter.id, role: renter.role },
      { itemId: item.id, startDate: start, endDate: end, pickupPointId: item.pickupPoints[0].pickupPointId },
      { requirePickupPoint: true });
    const price = item.rateTiers[0].pricePerDayVnd;
    const pct = item.depositPolicy!.percent;
    const held = await prisma.depositLedger.findFirstOrThrow({ where: { bookingId: booking.id, type: "DEPOSIT_HELD" } });
    console.log(`R1 booking #${booking.id} "${item.title}": giá/ngày ${price}, giá trị kê khai ${item.replacementValueVnd}, cọc ${pct}%`,
      `| theo BR-009-01: ${Math.round((price * 2 * pct) / 100)} | DepositLedger DEPOSIT_HELD: ${held.amountVnd}`);
    expect(held.amountVnd).toBe(Math.round((item.replacementValueVnd * pct) / 100));
  });

  it("R2: 03:30 ngày 27/12 giờ VN vẫn đặt được ngày 26/12", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-26T20:30:00Z") });
    try {
      console.log("R2 bây giờ (giờ VN):", new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }));
      expect(parseCreateBookingInput({ itemId: 1, startDate: "2026-12-26", endDate: "2026-12-26" }).startDate).toBe("2026-12-26");
      const item = await seededItem();
      const renter = await renterByEmail("linh@gearloop.local");
      const b = await createBookingRequest({ id: renter.id, role: renter.role },
        { itemId: item.id, startDate: "2026-12-26", endDate: "2026-12-26", pickupPointId: item.pickupPoints[0].pickupPointId },
        { requirePickupPoint: true });
      console.log(`R2 tạo được booking #${b.id} startDate=${b.startDate} status=${b.status}`);
    } finally {
      vi.useRealTimers();
    }
  });

  it("R3: người thuê mở claim trước thì chủ đồ không mở được claim nữa", async () => {
    await withDepositBooking(async (tx, { bookingId, ownerId, renterId }) => {
      const entryId = await returnedWithDamage(tx, bookingId, ownerId, renterId);
      const byRenter = await openClaim({ id: renterId, role: "RENTER" },
        { bookingId, conditionReportEntryId: entryId, amountRequestedVnd: 1, reason: "x" }, tx);
      console.log("R3 người thuê mở claim 1đ, lý do 'x':", byRenter.status);
      await expect(openClaim({ id: ownerId, role: "OWNER" },
        { bookingId, conditionReportEntryId: entryId, amountRequestedVnd: 900, reason: "Máy bị xước" }, tx))
        .rejects.toMatchObject({ code: "ERR-USR-018" });
      console.log("R3 chủ đồ mở claim sau đó: ERR-USR-018");
    });
  });

  it("R4-R6: trừ quá số yêu cầu; audit không có tỷ lệ; mã lỗi VND nói về phần trăm", async () => {
    await withDepositBooking(async (tx, { bookingId, ownerId, renterId }) => {
      const entryId = await returnedWithDamage(tx, bookingId, ownerId, renterId);
      const { id } = await openClaim({ id: ownerId, role: "OWNER" },
        { bookingId, conditionReportEntryId: entryId, amountRequestedVnd: 100, reason: "Xước nhẹ" }, tx);
      const admin = await tx.user.findUniqueOrThrow({ where: { email: "admin@gearloop.local" }, select: { id: true, role: true } });
      await expect(resolveClaim(admin, String(id), { amountAwardedVnd: 1_001, reason }, tx))
        .rejects.toMatchObject({ code: "ERR-USR-019" });
      await resolveClaim(admin, String(id), { amountAwardedVnd: 1_001, reason }, tx)
        .catch((e) => console.log("R6 award 1.001 > cọc 1.000:", e.status, e.code, e.message));
      for (const bad of [-10, 150]) {
        await expect(resolveClaim(admin, String(id), { amountAwardedVnd: 0, deductPercent: bad, reason }, tx))
          .rejects.toMatchObject({ code: "ERR-USR-019" });
      }
      const result = await resolveClaim(admin, String(id), { amountAwardedVnd: 1_000, reason }, tx); // đúng payload của UI
      console.log("R4 yêu cầu 100đ, admin trừ:", result.amountAwardedVnd);
      const audit = await tx.auditLog.findFirstOrThrow({ where: { action: "claim.resolve", entityId: String(id) } });
      console.log("R5 AuditLog.detail:", JSON.stringify(audit.detail));
      expect(audit.detail).not.toHaveProperty("deductPercent");
      const claim = await tx.damageClaim.findUniqueOrThrow({ where: { id } });
      console.log("R5 DamageClaim columns:", Object.keys(claim).join(","));
    });
  });
});
