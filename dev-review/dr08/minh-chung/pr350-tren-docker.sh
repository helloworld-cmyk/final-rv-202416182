#!/bin/bash
# DR08: trên bản production tự dựng (cổng 4308, giống Docker: chỉ `next start`), cọc có được hoàn sau 48h không.
set -euo pipefail
B=http://localhost:4308
D="${D:-./pr350-tam}"; mkdir -p "$D"
psql() { docker exec gl-pr-db psql -U gearloop -d gearloop -At -F ' | ' -c "$1"; }

login() { # $1 email, $2 cookie jar
  rm -f "$2"
  token=$(curl -s -c "$2" -b "$2" "$B/api/auth/csrf" | python3 -I -c 'import json,sys;print(json.load(sys.stdin)["csrfToken"])')
  curl -s -o /dev/null -c "$2" -b "$2" -X POST "$B/api/auth/callback/credentials" \
    --data-urlencode "csrfToken=$token" --data-urlencode "email=$1" --data-urlencode "password=demo123"
}

login an@gearloop.local "$D/renter.jar"
login mai@gearloop.local "$D/owner.jar"

id=$(curl -s -b "$D/renter.jar" -H 'Content-Type: application/json' -X POST "$B/api/bookings" \
  -d '{"itemId":2,"startDate":"2027-01-20","endDate":"2027-01-21","pickupPointId":1}' \
  | python3 -I -c 'import json,sys;print(json.load(sys.stdin)["data"]["id"])')
curl -s -o /dev/null -b "$D/owner.jar" -X POST "$B/api/bookings/$id/approve"
echo "booking #$id: $(psql "select status from \"Booking\" where id=$id")"

# Đưa đơn về RETURNED rồi lùi returnedAt 72 giờ (chỉ trên DB tạm; trigger chặn sửa returnedAt nên tắt tạm).
psql "update \"Booking\" set status='PICKED_UP' where id=$id" >/dev/null
psql "update \"Booking\" set status='RETURNED' where id=$id" >/dev/null
psql "alter table \"Booking\" disable trigger \"Booking_check_links\"; update \"Booking\" set \"returnedAt\" = (now() at time zone 'utc') - interval '72 hours' where id=$id; alter table \"Booking\" enable trigger \"Booking_check_links\";" >/dev/null

echo "--- đã trả 72 giờ, chờ 130 giây (hơn 2 chu kỳ cron 1 phút) ---"
sleep 130
curl -s -o "$D/deposits.html" -b "$D/renter.jar" "$B/deposits"
psql "select id, status, \"returnedAt\", round(extract(epoch from (now() at time zone 'utc') - \"returnedAt\")/3600) as hours from \"Booking\" where id=$id"
psql "select type, \"amountVnd\", \"eventKey\" from \"DepositLedger\" where \"bookingId\"=$id order by id"
echo "--- trang /deposits của người thuê ---"
python3 -I - "$D/deposits.html" "$id" <<'EOF'
import re, sys, html
text = re.sub(r"<script.*?</script>", " ", open(sys.argv[1], encoding="utf-8").read(), flags=re.S)
text = html.unescape(re.sub(r"<[^>]+>", " ", text)).replace("\xa0", " ")
text = re.sub(r"\s+", " ", text)
i = text.find(f"Lượt thuê # {sys.argv[2]}")
if i < 0:
    i = text.find(f"Lượt thuê #{sys.argv[2]}")
print(text[max(0, i - 60): i + 220])
EOF
echo "--- gọi tay route cron khi môi trường không có CRON_SECRET (giống docker-compose) ---"
curl -s -w ' HTTP %{http_code}\n' "$B/api/cron/deposits"
