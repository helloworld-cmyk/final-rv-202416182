"""Chạy luồng demo trong README trên bản tự triển khai http://localhost:4300.

Cần: pip install playwright pillow && playwright install chromium
Mỗi giai đoạn chạy riêng, đúng thứ tự: python3 -I flow.py <book|overlap|approve|pickup|return|after>
Biến môi trường: DR01_BASE (địa chỉ app), DR01_OUT (thư mục ảnh và file tạm).
Trạng thái (mã đơn, OTC) lưu ở DR01_OUT/state.json.
"""

import json
import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

from PIL import Image, ImageDraw
from playwright.sync_api import expect, sync_playwright

BASE = os.environ.get("DR01_BASE", "http://localhost:4300")
OUT = Path(os.environ.get("DR01_OUT", "dr01-shots")).resolve()
OUT.mkdir(parents=True, exist_ok=True)
STATE = OUT / "state.json"
ITEM_TITLE = "Máy ảnh Sony A7 III + lens 28-70mm"


def load() -> dict:
    return json.loads(STATE.read_text()) if STATE.exists() else {}


def save(**kv) -> None:
    STATE.write_text(json.dumps({**load(), **kv}, ensure_ascii=False, indent=1))


def shot(page, name: str, full: bool = True) -> None:
    page.wait_for_load_state("networkidle")
    page.screenshot(path=str(OUT / f"{name}.png"), full_page=full)
    print("ảnh:", name)


def login(browser, email: str):
    context = browser.new_context(viewport={"width": 1280, "height": 900}, locale="vi-VN", timezone_id="Asia/Ho_Chi_Minh")
    page = context.new_page()
    page.set_default_timeout(20_000)
    page.goto(f"{BASE}/login")
    page.locator("#email").fill(email)
    page.locator("#password").fill("demo123")
    page.get_by_role("button", name="Đăng nhập").click()
    page.wait_for_url(lambda url: "/login" not in url)
    print("đăng nhập:", email, "->", page.url)
    return page


def open_item(page) -> None:
    page.goto(f"{BASE}/items")
    page.get_by_role("link", name=ITEM_TITLE).first.click()
    page.wait_for_url("**/items/*")
    page.wait_for_load_state("networkidle")


def submit_booking(page, start: str, end: str) -> None:
    page.locator('input[name="startDate"]').fill(start)
    page.locator('input[name="endDate"]').fill(end)
    page.get_by_role("button", name="Gửi yêu cầu đặt thuê").click()


def stage_book(browser) -> None:
    today = datetime.now(timezone.utc).date()  # app tính "hôm nay" theo UTC
    start, end = today.isoformat(), (today + timedelta(days=1)).isoformat()
    page = login(browser, "an@gearloop.local")
    open_item(page)
    shot(page, "11-an-chi-tiet-thiet-bi-lich-trong")
    page.locator('input[name="startDate"]').fill(start)
    page.locator('input[name="endDate"]').fill(end)
    shot(page, "12-an-chon-2-ngay-xem-gia-coc")
    page.get_by_role("button", name="Gửi yêu cầu đặt thuê").click()
    done = page.get_by_text("Đã gửi yêu cầu đặt thuê #")
    expect(done).to_be_visible()
    booking_id = int(done.inner_text().split("#")[1])
    save(bookingId=booking_id, start=start, end=end)
    print("đơn:", booking_id, start, end)
    shot(page, "13-an-da-gui-yeu-cau")
    page.goto(f"{BASE}/deposits")
    shot(page, "14-an-so-coc-giu-coc")


def stage_overlap(browser) -> None:
    state = load()
    page = login(browser, "linh@gearloop.local")
    open_item(page)
    submit_booking(page, state["start"], state["end"])
    alert = page.get_by_role("alert").filter(has_text="")
    page.wait_for_timeout(2500)
    texts = [t.strip() for t in alert.all_inner_texts() if t.strip()]
    print("thông báo sau khi đặt trùng:", texts)
    assert page.get_by_text("Đã gửi yêu cầu đặt thuê #").count() == 0, "đặt trùng KHÔNG bị chặn"
    shot(page, "15-linh-dat-trung-ngay-bi-tu-choi")


def stage_approve(browser) -> None:
    booking_id = load()["bookingId"]
    page = login(browser, "mai@gearloop.local")
    page.goto(f"{BASE}/requests")
    shot(page, "16-mai-danh-sach-yeu-cau")
    page.get_by_role("button", name="Duyệt đơn").first.click()
    expect(page.get_by_text(f"Đã duyệt đơn #{booking_id}")).to_be_visible()
    shot(page, "17-mai-da-duyet")
    page.goto(f"{BASE}/bookings/{booking_id}/handover")
    region = page.get_by_role("region", name="Mã xác thực nhận đồ (OTC)")
    otc = region.locator("p.font-mono").inner_text().strip()
    save(pickupOtc=otc)
    print("OTC nhận đồ (mai thấy):", otc)
    shot(page, "18-mai-thay-otc-nhan-do")


def make_photo(phase: str) -> Path:
    path = OUT / f"photo-{phase}.jpg"
    image = Image.new("RGB", (800, 600), (210, 214, 220))
    draw = ImageDraw.Draw(image)
    draw.rectangle((200, 180, 600, 440), outline=(40, 40, 40), width=8)
    draw.ellipse((320, 230, 480, 390), outline=(40, 40, 40), width=8)
    draw.text((20, 20), f"DR01 anh thu {phase} - khong phai anh that", fill=(0, 0, 0))
    image.save(path, "JPEG", quality=85)
    return path


def fill_report(page, otc: str, phase: str) -> int:
    page.get_by_label("Mã xác thực", exact=False).first.fill(otc)
    fieldsets = page.locator("form fieldset")
    count = fieldsets.count()
    for i in range(count):
        fieldsets.nth(i).get_by_label("Đạt (OK)").check()
    fieldsets.nth(0).locator('input[type="file"]').set_input_files(str(make_photo(phase)))
    expect(fieldsets.nth(0).get_by_text("Ảnh đang dùng:")).to_be_visible()
    return count


def stage_pickup(browser) -> None:
    state = load()
    page = login(browser, "an@gearloop.local")
    page.goto(f"{BASE}/bookings")
    shot(page, "19-an-don-da-duyet")
    page.goto(f"{BASE}/bookings/{state['bookingId']}/handover")
    count = fill_report(page, state["pickupOtc"], "PICKUP")
    print("mục checklist:", count)
    shot(page, "20-an-dien-bien-ban-nhan")
    page.get_by_role("button", name="Xác nhận", exact=False).last.click()
    region = page.get_by_role("region", name="Mã xác thực trả đồ (OTC)")
    expect(region).to_be_visible()
    otc = region.locator("p.font-mono").inner_text().strip()
    save(returnOtc=otc)
    print("OTC trả đồ (an thấy):", otc)
    page.reload()
    shot(page, "21-an-da-nhan-do")


def stage_return(browser) -> None:
    state = load()
    page = login(browser, "mai@gearloop.local")
    page.goto(f"{BASE}/bookings/{state['bookingId']}/handover")
    fill_report(page, state["returnOtc"], "RETURN")
    shot(page, "22-mai-dien-bien-ban-tra")
    page.get_by_role("button", name="Xác nhận", exact=False).last.click()
    expect(page.get_by_text("Đã xác nhận trả đồ lúc")).to_be_visible()
    page.reload()
    shot(page, "23-mai-da-nhan-lai-do")


def stage_after(browser) -> None:
    state = load()
    page = login(browser, "an@gearloop.local")
    page.goto(f"{BASE}/deposits")
    shot(page, "24-an-so-coc-sau-khi-tra")
    page.goto(f"{BASE}/bookings/{state['bookingId']}/handover")
    shot(page, "25-an-han-hoan-coc")


with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    try:
        globals()[f"stage_{sys.argv[1]}"](browser)
    except Exception:
        for i, ctx in enumerate(browser.contexts):
            for j, pg in enumerate(ctx.pages):
                pg.screenshot(path=str(OUT / f"loi-{sys.argv[1]}-{i}-{j}.png"), full_page=True)
        raise
    finally:
        browser.close()
