-- DR08 / PR #370: phiếu trong DB và audit của lần Admin hủy đơn #3.
select count(*) as so_phieu from "RentalVoucher";
select "entityId" as don, detail->>'safetyCategory' as nhom_ly_do, detail->>'faultParty' as ben_loi
from "AuditLog" where action = 'booking.cancel_by_admin' and "entityId" = '3';
