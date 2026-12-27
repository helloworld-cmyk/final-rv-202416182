#!/bin/sh
# Đối chiếu DB sau mỗi bước nghiệp vụ. Chỉ SELECT.
# Dùng: sh check.sh "<nhãn bước>"    (đổi container DB bằng biến DR01_DB)
Q() { docker exec "${DR01_DB:-gearloop-db-1}" psql -U gearloop -d gearloop -c "$1"; }
echo "===== $1 — $(date '+%d/%m/%Y %H:%M:%S %z') (cột thời gian trong DB là UTC) ====="
Q 'select id, "itemId", "renterId", "startDate", "endDate", status, "totalVnd", "depositVnd", "returnedAt" from "Booking" order by id'
Q 'select date, kind, "bookingId" from "CalendarDay" where "itemId"=(select "itemId" from "Booking" order by id limit 1) and date < current_date + 4 order by date'
Q 'select id, "bookingId", type, "amountVnd", "eventKey", "createdAt" from "DepositLedger" order by id'
Q 'select id, action, "actorId", "entityId", "createdAt" from "AuditLog" order by id'
Q 'select "bookingId", phase, "reporterId", (select count(*) from "ConditionReportEntry" e where e."reportId"=r.id) entries, (select count(*) from "ConditionPhotoUpload" p where p."attachedReportId"=r.id) photos from "ConditionReport" r order by id'
