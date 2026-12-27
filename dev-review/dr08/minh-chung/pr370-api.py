"""DR08 / PR #370: Admin hủy khẩn cấp rồi đọc thông báo, ví voucher của hai bên. Chỉ gọi HTTP, không cần trình duyệt.

Chạy: python3 -I pr370-api.py [URL gốc, mặc định http://localhost:4308]
"""
import html
import http.cookiejar
import json
import re
import sys
import urllib.error
import urllib.parse
import urllib.request

BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:4308"


def login(email):
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    token = json.load(opener.open(f"{BASE}/api/auth/csrf"))["csrfToken"]
    form = urllib.parse.urlencode({"csrfToken": token, "email": email, "password": "demo123"}).encode()
    opener.open(f"{BASE}/api/auth/callback/credentials", data=form)
    return opener


def call(opener, method, path, body=None):
    request = urllib.request.Request(
        f"{BASE}{path}",
        data=json.dumps(body).encode() if body is not None else None,
        headers={"Content-Type": "application/json"} if body is not None else {},
        method=method,
    )
    try:
        with opener.open(request) as response:
            return response.status, json.load(response)
    except urllib.error.HTTPError as error:
        return error.code, json.load(error)


def page_text(opener, path):
    raw = opener.open(f"{BASE}{path}").read().decode()
    raw = re.sub(r"<script.*?</script>", " ", raw, flags=re.S)
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", raw)).replace("\xa0", " "))


renter, owner, admin = (login(f"{name}@gearloop.local") for name in ("an", "mai", "admin"))

status, body = call(renter, "POST", "/api/bookings",
                    {"itemId": 1, "startDate": "2027-01-12", "endDate": "2027-01-13", "pickupPointId": 1})
booking_id = body["data"]["id"]
print(f"POST /api/bookings -> {status}, đơn #{booking_id}")

status, body = call(owner, "POST", f"/api/bookings/{booking_id}/approve", {})
print(f"chủ đồ duyệt -> {status} {body['data']['status']}")

payload = {"reason": "Thiết bị lỗi pin, có nguy cơ cháy nổ"}
status, body = call(admin, "POST", f"/api/admin/bookings/{booking_id}/cancel", payload)
data = body["data"]
print(f"Admin hủy, body {json.dumps(payload, ensure_ascii=False)} -> {status} "
      + json.dumps({key: data[key] for key in ("voucherIssued", "ownerStrikeRecorded", "rentalRefundPolicyVnd")}))

for label, opener in (("người thuê", renter), ("chủ đồ", owner)):
    status, body = call(opener, "GET", "/api/notifications")
    for item in body["data"]["items"]:
        if item["bookingId"] == booking_id and item["code"] in ("NTF-005", "NTF-006"):
            print(f"GET /api/notifications ({label}): {item['code']} | {item['title']} | {item['message']}")
    text = page_text(opener, "/notifications")
    found = [title for title in ("Chủ thiết bị đã hủy đơn thuê", "Người thuê đã hủy đơn thuê") if title in text]
    print(f"HTML /notifications ({label}) chứa tiêu đề: {found}")

status, body = call(renter, "GET", "/api/vouchers")
print(f"GET /api/vouchers (người thuê) -> {status} {json.dumps(body, ensure_ascii=False)}")
