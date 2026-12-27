"""DR09 phần A: đếm lớp code, test, dòng theo đuôi file (thay cloc), quy trình Git, secret.

Chạy trong thư mục repo gearloop đã clone: python3 -I phan_a.py
"""
import collections
import os
import re
import subprocess


def git(*args):
    return subprocess.run(["git", *args], check=True, capture_output=True, text=True).stdout


files = [f for f in git("ls-files").split("\n") if f]
read = lambda f: open(f, encoding="utf-8", errors="ignore").read()
count = lambda pat: sum(bool(re.search(pat, f)) for f in files)

print("file Git quản lý:", len(files))
print("route handler (src/app/api/**/route.ts):", count(r"^src/app/api/.*route\.ts$"))
print("trang UI (src/app/**/page.tsx):", count(r"^src/app/.*page\.tsx$"))
print("service:", count(r"^src/server/services/(?!.*\.test\.)"), "| repository:", count(r"^src/server/repositories/(?!.*\.test\.)"))
print("model Prisma:", len(re.findall(r"^model\s+\w+", read("prisma/schema.prisma"), re.M)),
      "| migration:", count(r"^prisma/migrations/.*/migration\.sql$"))

tests = [f for f in files if re.search(r"\.(test|spec)\.tsx?$", f)]
cases = {f: len(re.findall(r"(?m)^\s*(?:it|test)(?:\.(?:each|only|skip|concurrent)\b[^\n(]*)?\(", read(f))) for f in tests}
print("file test:", len(tests), "(Vitest", sum(not f.startswith("e2e/") for f in tests), "+ Playwright",
      sum(f.startswith("e2e/") for f in tests), ") | khai báo it/test:", sum(cases.values()),
      "| file không có test nào:", sum(n == 0 for n in cases.values()))

print("\ndòng theo đuôi file (bỏ package-lock.json và file nhị phân):")
lines, num = collections.Counter(), collections.Counter()
for f in files:
    if f == "package-lock.json":
        continue
    try:
        text = open(f, encoding="utf-8").read()
    except UnicodeDecodeError:
        continue
    ext = os.path.splitext(f)[1] or os.path.basename(f)
    lines[ext] += text.count("\n")
    num[ext] += 1
for ext, n in lines.most_common(8):
    print(f"  {ext:8} {num[ext]:4} file {n:6} dòng")

first = git("log", "--first-parent", "--format=%s", "main").strip().split("\n")
with_pr = sum(bool(re.search(r"\(#\d+\)\s*$", s)) for s in first)
print(f"\nmain (first-parent): {len(first)} commit, {with_pr} có số PR ở cuối, {len(first) - with_pr} không")
print("file rác bị commit (node_modules, dist, target, build, coverage, *.class, .env):",
      count(r"(^|/)(node_modules|dist|target|build|coverage)/|\.class$|(^|/)\.env(\.(?!example$).*)?$"))
secret = re.compile(r"AKIA[0-9A-Z]{16}|BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY|gh[pousr]_[A-Za-z0-9]{36}|sk-[A-Za-z0-9]{32,}|AIza[0-9A-Za-z_-]{35}")
print("file có chuỗi giống khóa API/khóa riêng:", sum(bool(secret.search(read(f))) for f in files))
