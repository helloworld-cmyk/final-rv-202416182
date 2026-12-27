// AC-005-07: đo mã lỗi người thua khi hai Renter đặt cùng một ngày, 10 lần.
import { afterAll, describe, it } from "vitest";
import { prisma } from "../src/server/db/client";
import { createBookingRequest } from "../src/server/services/booking.service";

afterAll(() => prisma.$disconnect());

describe("DR03 race", () => {
  it("R7: mã lỗi của người thua", async () => {
    const item = await prisma.item.findFirstOrThrow({
      where: { owner: { email: "mai@gearloop.local" } }, orderBy: { id: "asc" }, include: { pickupPoints: true },
    });
    const renters = await prisma.user.findMany({ where: { email: { in: ["an@gearloop.local", "linh@gearloop.local"] } } });
    const tally: Record<string, number> = {};
    for (let i = 45; i < 55; i++) {
      const day = new Date(Date.now() + i * 86_400_000).toISOString().slice(0, 10);
      const results = await Promise.allSettled(renters.map((r) => createBookingRequest(
        { id: r.id, role: r.role },
        { itemId: item.id, startDate: day, endDate: day, pickupPointId: item.pickupPoints[0].pickupPointId },
        { requirePickupPoint: true },
      )));
      const won = results.filter((r) => r.status === "fulfilled").length;
      const codes = results.flatMap((r) => (r.status === "rejected" ? [(r.reason as { code: string }).code] : []));
      const key = `${won} thắng, thua nhận ${codes.join("+")}`;
      tally[key] = (tally[key] ?? 0) + 1;
    }
    console.log("R7", JSON.stringify(tally));
  });
});
