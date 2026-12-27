-- Chỉ chạy trên DB thử nghiệm. <id> là lượt thuê #2 trong dr02-1.md.
UPDATE "Booking" SET status = 'PICKED_UP' WHERE id = <id>;
UPDATE "Booking" SET status = 'RETURNED' WHERE id = <id>;
ALTER TABLE "Booking" DISABLE TRIGGER USER;  -- returnedAt chỉ ghi được một lần
UPDATE "Booking" SET "returnedAt" = timezone('UTC', now()) - interval '72 hours' WHERE id = <id>;
ALTER TABLE "Booking" ENABLE TRIGGER USER;
