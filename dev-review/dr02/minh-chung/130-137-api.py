"""DR02: kiểm chứng #130 và #137 bằng API và HTML server trả về, trên app/DB riêng (4303/55439)."""
import datetime
import html
import http.cookiejar
import json
import re
import subprocess
import urllib.error
import urllib.parse
import urllib.request

BASE = "http://localhost:4303"
jar = http.cookiejar.CookieJar()


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


web = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar), NoRedirect)


def call(method, path, data=None, form=False):
    headers = {}
    if data is not None:
        headers["Content-Type"] = "application/x-www-form-urlencoded" if form else "application/json"
        data = (urllib.parse.urlencode(data) if form else json.dumps(data)).encode()
    req = urllib.request.Request(BASE + path, data=data, headers=headers, method=method)
    try:
        with web.open(req, timeout=30) as res:
            return res.status, res.read().decode()
    except urllib.error.HTTPError as err:  # giữ nguyên 302 (đăng nhập) và lỗi 4xx/5xx để in ra
        return err.code, err.read().decode()


def psql(sql):
    cmd = ["docker", "exec", "gl-dr02-db", "psql", "-U", "gearloop", "-d", "gearloop", "-c", sql]
    return subprocess.run(cmd, check=True, capture_output=True, text=True).stdout.strip()


def deposits_text():
    status, body = call("GET", "/deposits")
    body = re.sub(r"<script.*?</script>", " ", body, flags=re.S)
    text = html.unescape(re.sub(r"<[^>]+>", "\n", body)).replace("\xa0", " ")
    lines = [line.strip() for line in text.split("\n") if line.strip()]
    start = next((i for i, line in enumerate(lines) if line.startswith("Lượt thuê")), 0)
    return status, " | ".join(lines[start:start + 40])


print("# DR02 · API và HTML server trả về, image gearloop-app, DB riêng, renter an@")
print("# Thời điểm (UTC):", datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M"))
_, csrf = call("GET", "/api/auth/csrf")
call("POST", "/api/auth/callback/credentials",
     {"csrfToken": json.loads(csrf)["csrfToken"], "email": "an@gearloop.local", "password": "demo123"}, form=True)
_, session = call("GET", "/api/auth/session")
print("session:", json.loads(session)["user"].get("email"))

status, text = deposits_text()
print("\n$ GET /deposits (trước khi hủy) ->", status)
print(text)

status, body = call("POST", "/api/bookings/1/cancel", {"reason": "DR02 kiem chung huy muon"})
print("\n$ POST /api/bookings/1/cancel ->", status)
data = json.loads(body)["data"]
print(json.dumps({k: v for k, v in data.items() if k in (
    "status", "within48h", "rentalRefundPercent", "rentalRefundPolicyVnd", "releasedDepositVnd", "warning")}
    or data, ensure_ascii=False, indent=1))

print("\n$ psql: sổ cọc lượt #1 và nhật ký hủy")
print(psql('select type, "amountVnd" from "DepositLedger" where "bookingId"=1 order by id;'))
print(psql('select action, detail from "AuditLog" where action like \'booking.%cancel%\' or action like \'booking.refund%\' order by id;'))

status, text = deposits_text()
print("\n$ GET /deposits (sau khi hủy; lượt #2 đã RETURNED hơn 72 giờ) ->", status)
print(text)
