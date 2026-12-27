"""So mọi file trong /app của container gearloop-app-1 với bản clone tag v2.0.0.

Chạy: python3 -I compare_app_vs_clone.py <thư mục clone>
Chỉ đọc container (find + sha256sum), không ghi gì.
"""

import hashlib
import subprocess
import sys
from pathlib import Path

clone = Path(sys.argv[1])
container = "gearloop-app-1"


def run(*args: str) -> str:
    return subprocess.run(args, check=True, capture_output=True, text=True).stdout


tracked = run("git", "-C", str(clone), "ls-files", "-z").split("\0")
tracked = [p for p in tracked if p]

# /app không có node_modules và .next trong phép so: đó là sản phẩm của npm ci / npm run build.
listing = run(
    "docker", "exec", container, "sh", "-c",
    "cd /app && find . -type f ! -path './node_modules/*' ! -path './.next/*' -exec sha256sum {} +",
)
in_image = {}
for line in listing.splitlines():
    digest, path = line.split("  ", 1)
    in_image[path.removeprefix("./")] = digest

same, different, missing = [], [], []
for path in tracked:
    local = hashlib.sha256((clone / path).read_bytes()).hexdigest()
    if path not in in_image:
        missing.append(path)
    elif in_image[path] == local:
        same.append(path)
    else:
        different.append(path)
extra = sorted(set(in_image) - set(tracked))


def top(paths: list[str]) -> str:
    counts: dict[str, int] = {}
    for p in paths:
        key = p.split("/", 1)[0] + ("/" if "/" in p else "")
        counts[key] = counts.get(key, 0) + 1
    return ", ".join(f"{k} {v}" for k, v in sorted(counts.items()))


print(f"file git theo dõi ở v2.0.0 : {len(tracked)}")
print(f"có trong image và trùng    : {len(same)}")
print(f"có trong image nhưng khác  : {len(different)} {different}")
print(f"không có trong image       : {len(missing)}")
print(f"  theo thư mục gốc         : {top(missing)}")
print(f"file trong /app ngoài git  : {len(extra)} {extra}")
print()
print("trùng theo thư mục gốc:", top(same))
print()
for path in [
    "package.json",
    "prisma/schema.prisma",
    "src/db/seed.ts",
    "src/server/services/booking.service.ts",
    "src/server/services/condition-report.service.ts",
    "src/app/api/cron/deposits/route.ts",
]:
    local = hashlib.sha256((clone / path).read_bytes()).hexdigest()
    print(f"{path}\n  clone {local}\n  image {in_image.get(path)}")
