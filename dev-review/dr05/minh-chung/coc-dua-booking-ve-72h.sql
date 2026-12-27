-- DB tạm gl-pat-db: đưa booking 1 về RETURNED cách đây 72 giờ (quá cửa sổ khiếu nại 48 giờ).
-- Trigger chặn sửa returnedAt nên tắt tạm trên DB tạm rồi bật lại ngay.
BEGIN;
ALTER TABLE "Booking" DISABLE TRIGGER "Booking_check_links";
UPDATE "Booking" SET status='RETURNED', "returnedAt"=timezone('UTC', now()) - interval '72 hours' WHERE id=1;
ALTER TABLE "Booking" ENABLE TRIGGER "Booking_check_links";
COMMIT;
