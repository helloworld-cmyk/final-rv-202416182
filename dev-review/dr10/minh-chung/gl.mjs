// Gọi API GearLoop bằng fetch (giữ cookie Auth.js) và đọc DB của stack thử nghiệm DR10/DR11.
import { execFileSync } from "node:child_process";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

export class Client {
  constructor(base) {
    this.base = base;
    this.jar = new Map();
  }

  async request(path, init = {}) {
    const headers = new Headers(init.headers);
    if (this.jar.size) {
      headers.set("cookie", [...this.jar].map(([k, v]) => `${k}=${v}`).join("; "));
    }
    const res = await fetch(this.base + path, { ...init, headers, redirect: "manual" });
    for (const line of res.headers.getSetCookie()) {
      const [pair] = line.split(";");
      const at = pair.indexOf("=");
      const [name, value] = [pair.slice(0, at), pair.slice(at + 1)];
      if (value) this.jar.set(name, value);
      else this.jar.delete(name);
    }
    const text = await res.text();
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      body = text.slice(0, 300);
    }
    return { status: res.status, body };
  }

  async login(email, password = "demo123") {
    const csrf = await this.request("/api/auth/csrf");
    await this.request("/api/auth/callback/credentials", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ csrfToken: csrf.body.csrfToken, email, password }),
    });
    const session = await this.request("/api/auth/session");
    if (!session.body?.user) throw new Error(`Đăng nhập ${email} thất bại: ${JSON.stringify(session.body)}`);
    this.user = session.body.user;
    return this;
  }

  get(path, headers) {
    return this.request(path, { headers });
  }

  post(path, data) {
    return this.request(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
  }

  patch(path, data) {
    return this.request(path, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(data),
    });
  }

  async upload(bookingId, phase) {
    const form = new FormData();
    form.set("file", new Blob([PNG], { type: "image/png" }), "anh.png");
    form.set("bookingId", String(bookingId));
    form.set("phase", phase);
    form.set("capturedAt", new Date().toISOString());
    const res = await this.request("/api/uploads/condition-photos", { method: "POST", body: form });
    return must(res).url;
  }
}

export async function login(base, email) {
  return new Client(base).login(email);
}

export function must({ status, body }, expected = 200) {
  if (status !== expected) throw new Error(`Mong đợi HTTP ${expected}, nhận ${status}: ${JSON.stringify(body)}`);
  return body?.data ?? body;
}

export function show({ status, body }) {
  return `HTTP ${status} ${JSON.stringify(body)}`;
}

export function todayUtc(offset = 0) {
  return new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
}

export async function createBooking(renter, itemId, startDate, endDate = startDate) {
  const item = must(await renter.get(`/api/items/${itemId}`));
  return renter.post("/api/bookings", { itemId, startDate, endDate, pickupPointId: item.pickupPoints[0].id });
}

export const approve = (owner, id) => owner.post(`/api/bookings/${id}/approve`);

export async function handover(actor, id) {
  return must(await actor.get(`/api/bookings/${id}/handover`));
}

async function submitReport(actor, id, phase, otcCode) {
  const detail = await handover(actor, id);
  const photoUrl = await actor.upload(id, phase);
  const entries = detail.checklistTemplate.map((item, index) => ({
    checklistItemId: item.id,
    state: "OK",
    ...(index === 0 ? { photoUrl } : {}),
  }));
  const action = phase === "PICKUP" ? "pickup" : "return";
  return actor.post(`/api/bookings/${id}/${action}`, { otcCode, capturedAt: new Date().toISOString(), entries });
}

export async function pickup(owner, renter, id) {
  const otc = (await handover(owner, id)).handoverOtc.pickup.counterpartyCode;
  return submitReport(renter, id, "PICKUP", otc);
}

export async function giveBack(owner, renter, id) {
  const otc = (await handover(renter, id)).handoverOtc.return.counterpartyCode;
  return submitReport(owner, id, "RETURN", otc);
}

export function psql(container, sql) {
  return execFileSync(
    "docker",
    ["exec", container, "psql", "-U", "gearloop", "-d", "gearloop", "-v", "ON_ERROR_STOP=1", "-c", sql],
    { encoding: "utf8" },
  ).trimEnd();
}

export function scalar(container, sql) {
  return execFileSync(
    "docker",
    ["exec", container, "psql", "-U", "gearloop", "-d", "gearloop", "-v", "ON_ERROR_STOP=1", "-tAc", sql],
    { encoding: "utf8" },
  ).trim();
}

// Giả lập thời gian đã trôi: returnedAt do DB ghi và trigger chặn sửa, nên tắt trigger tạm trên DB thử nghiệm.
export function backdateReturn(container, bookingId, hours) {
  return psql(
    container,
    `BEGIN;
ALTER TABLE "Booking" DISABLE TRIGGER "Booking_check_links";
UPDATE "Booking" SET "returnedAt" = "returnedAt" - interval '${hours} hours' WHERE id = ${bookingId};
ALTER TABLE "Booking" ENABLE TRIGGER "Booking_check_links";
COMMIT;`,
  );
}

export function bookingState(container, bookingId) {
  return psql(
    container,
    `SELECT b.id, b.status, b."depositVnd", b."returnedAt", date_trunc('second', now() AT TIME ZONE 'UTC') AS db_now_utc,
  (SELECT string_agg(type || ' ' || "amountVnd", ', ' ORDER BY id) FROM "DepositLedger" l WHERE l."bookingId" = b.id) AS ledger
FROM "Booking" b WHERE b.id = ${bookingId};`,
  );
}
