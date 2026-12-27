"""Kiểm tra các khẳng định kiến trúc trên mã nguồn gearloop.

Chạy: python3 -I kiem-tra-kien-truc.py <thư mục repo>
Chỉ đọc file, không sửa gì.
"""
import os
import re
import sys
from pathlib import Path

repo = Path(sys.argv[1])
src = repo / "src"


def rel(p):
    return str(p.relative_to(repo))


def code_files(base):
    return sorted(p for p in base.rglob("*.ts*") if ".test." not in p.name)


def read(p):
    return p.read_text(encoding="utf-8")


def hits(files, pattern):
    rx = re.compile(pattern)
    return [f"{rel(f)}:{i}" for f in files for i, line in enumerate(read(f).splitlines(), 1) if rx.search(line)]


def show(title, rows):
    print(f"\n## {title}: {len(rows)}")
    for r in rows:
        print("  ", r)


routes = sorted((src / "app/api").rglob("route.ts"))
services = code_files(src / "server/services")
repos = code_files(src / "server/repositories")
pages = sorted((src / "app").rglob("page.tsx"))
schema = read(repo / "prisma/schema.prisma")

print("## Số lượng")
print("   route.ts:", len(routes))
print("   service (*.ts ở server/services):", len(list((src / "server/services").glob("*.ts"))),
      "+ booking/:", len(list((src / "server/services/booking").glob("*.ts"))))
print("   repository:", len(repos))
print("   page.tsx:", len(pages), "| gọi service:", sum("server/services" in read(p) for p in pages))
print("   model Prisma:", len(re.findall(r"^model ", schema, re.M)),
      "| migration:", sum(1 for d in (repo / "prisma/migrations").iterdir() if d.is_dir()))

show("Route không import service nào", [rel(r) for r in routes if "server/services" not in read(r)])
show("Route import repository", [rel(r) for r in routes if "server/repositories" in read(r)])
show("Route import Prisma client", [rel(r) for r in routes if "server/db/client" in read(r)])

models = [m[0].lower() + m[1:] for m in re.findall(r"^model (\w+)", schema, re.M)]
query_rx = r"\b(prisma|db|tx|client)\.(" + "|".join(models) + r")\.|\$queryRaw|\$executeRaw"
outside = [f for f in code_files(src)
           if not rel(f).startswith(("src/server/repositories/", "src/db/"))]
show("Truy vấn Prisma ngoài tầng repository (không tính seed)", hits(outside, query_rx))
show("Service import server/db/client", [rel(s) for s in services if re.search(r'db/client"', read(s))])
show("$transaction trong repository", hits(repos, r"\$transaction"))
show("AppError/ERR- trong repository", hits(repos, r"new AppError|ERR-(USR|SYS)"))

show("File trong src/lib import src/server", [
    rel(f) for f in code_files(src / "lib") if re.search(r'from "(\.\./)+server/|from "@/server/', read(f))])
client = [f for f in code_files(src) if read(f).lstrip().startswith('"use client"')]
show("Client component import giá trị từ src/server (không tính import type)", [
    rel(f) for f in client
    if re.search(r'^import (?!type )[^;]*from "@/server/', read(f), re.M)])

# Vòng phụ thuộc ở mức file (bỏ qua import type)
graph = {}
for f in code_files(src):
    for m in re.finditer(r'^(?:import|export)\s+(?!type\b)[^;]*?from\s+"([^"]+)"', read(f), re.M):
        spec = m.group(1)
        if spec.startswith("@/"):
            base = src / spec[2:]
        elif spec.startswith("."):
            base = Path(os.path.normpath(f.parent / spec))
        else:
            continue
        for cand in (Path(f"{base}.ts"), Path(f"{base}.tsx"), base / "index.ts"):
            if cand.is_file():
                graph.setdefault(f, []).append(cand)
                break
cycles, state = [], {}


def walk(node, stack):
    state[node] = 1
    stack.append(node)
    for nxt in graph.get(node, []):
        if state.get(nxt) == 1:
            cycles.append(" -> ".join(rel(x) for x in stack[stack.index(nxt):] + [nxt]))
        elif not state.get(nxt):
            walk(nxt, stack)
    stack.pop()
    state[node] = 2


for f in code_files(src):
    if not state.get(f):
        walk(f, [])
show("Vòng phụ thuộc giữa các file", cycles)

show("Service dài hơn 300 dòng", [
    f"{rel(s)}: {len(read(s).splitlines())} dòng" for s in services if len(read(s).splitlines()) > 300])
show("Service import guard assertActiveAdmin từ admin-user.service", [
    rel(s) for s in services if re.search(r'assertActiveAdmin,?[^;]*from "\./admin-user\.service"', read(s), re.S)])

print("\n## Hàm không có nơi gọi trong src (ngoài dòng khai báo)")
whole = {f: read(f) for f in code_files(src)}
for name in ("parseJsonInput", "dispatchNotificationsUpdated", "findNextAvailableVoucher", "parseClaimResolution"):
    total = sum(len(re.findall(rf"\b{name}\b", s)) for s in whole.values())
    print(f"   {name}: {max(total - 1, 0)} lời gọi" if total else f"   {name}: không tồn tại trong src")
