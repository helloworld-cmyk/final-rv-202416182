// Chạy ở thư mục gốc bản v2.0.0: AMOUNTS=40001,50000 DATABASE_URL=postgres://.../gearloop_test npx tsx pr377-retry.ts
// (số tiền truyền qua biến môi trường để message lỗi của Prisma không tình cờ trích dòng code chứa số đó)
import { isConcurrencyConflict, runTransactionWithRetry } from "./src/server/utils/transaction";
import { PrismaClient } from "@prisma/client";

// DR08 / PR #377: cùng một lỗi validation, chỉ khác số tiền truyền vào.
async function main() {
  const db = new PrismaClient({ errorFormat: "minimal" });
  for (const amountVnd of (process.env.AMOUNTS ?? "").split(",").map(Number)) {
    let attempts = 0;
    try {
      await runTransactionWithRetry(db, async (tx) => {
        attempts += 1;
        await tx.depositLedger.create({ data: { bookingId: 1, type: "DEPOSIT_HELD", amountVnd, eventKey: "dr08", reason: 123 as never } });
      });
    } catch (e) {
      const error = e as Error & { code?: string };
      console.log(`amountVnd=${amountVnd}: số lần chạy=${attempts}, lỗi trả ra=${error.code ?? error.name}`);
    }
  }
  console.log("Error thường 'amountVnd 40001 không hợp lệ' -> isConcurrencyConflict =", isConcurrencyConflict(new Error("amountVnd 40001 không hợp lệ")));
  await db.$disconnect();
}
main();
