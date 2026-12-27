"""DR09: đo công sức từng thành viên từ git và dữ liệu GitHub đã tải sẵn.

Chỉ đọc repo gearloop (git log/show) và temp/dr/github/*.json.
"""
import collections
import glob
import hashlib
import json
import os
import re
import subprocess
from datetime import datetime, timedelta, timezone

REPO = os.environ.get("GEARLOOP_REPO", "gearloop")
GH = os.environ.get("GEARLOOP_GITHUB_JSON", "temp/dr/github")  # JSON tải từ GitHub API
TIP = "10b1095"
VN = timezone(timedelta(hours=7))

MEMBERS = ["Duc140610", "dungbim49", "bv09", "Smo1brainer", "DucHieu111", "QuocAnh-Nguyen", "tt-dat", "trunganhpham19"]
# Khóa là 12 ký tự đầu của SHA-256 địa chỉ email commit, để không đăng lại email cá nhân.
EMAIL_SHA = {
    "460a81596ad1": "Duc140610",
    "903f330a107a": "dungbim49",
    "d47d0994f60d": "bv09",
    "87b3ab3b76e3": "bv09",
    "c200983567c7": "Smo1brainer",
    "97af636414c2": "DucHieu111",
    "c2508b35bd1d": "QuocAnh-Nguyen",
    "b56b1adabf1b": "tt-dat",
    "42286739284b": "trunganhpham19",
    "2a9e8319f026": "trunganhpham19",
}


def login_of(email, name):
    return EMAIL_SHA.get(hashlib.sha256(email.encode()).hexdigest()[:12], name)


def git(*args):
    return subprocess.run(["git", "-C", REPO, *args], check=True, capture_output=True, text=True).stdout


def load(pattern):
    out = []
    for f in sorted(glob.glob(f"{GH}/{pattern}")):
        out += json.load(open(f))
    return out


FMT = "%H%x1f%P%x1f%an%x1f%ae%x1f%at%x1f%s%x1e"


def commits(*rev):
    rows = []
    for rec in git("log", f"--format={FMT}", *rev).split("\x1e"):
        rec = rec.strip("\n")
        if not rec:
            continue
        sha, parents, an, ae, at, subj = rec.split("\x1f")
        rows.append(dict(sha=sha, parents=parents.split(), an=an, ae=ae, at=int(at), subj=subj))
    return rows


pulls = load("pulls_p*.json")
merged = [p for p in pulls if p["merged_at"]]
main = commits(TIP)
main_by_sha = {c["sha"]: c for c in main}
squash_of = {p["merge_commit_sha"]: p["number"] for p in merged}

# --- 1. Commit gốc: thay mỗi squash trên main bằng các commit trên nhánh PR ---
branch = {}
pr_commit_authors = {}
for p in merged:
    n, m = p["number"], p["merge_commit_sha"]
    try:
        rows = commits("--no-merges", f"{m}^..refs/review/pr-{n}")
    except subprocess.CalledProcessError:
        print("!! không lấy được nhánh PR", n)
        continue
    pr_commit_authors[n] = collections.Counter(login_of(c["ae"], c["an"]) for c in rows)
    for c in rows:
        c["pr"] = n
        branch.setdefault(c["sha"], c)

direct = []
for c in main:
    if len(c["parents"]) > 1 or c["sha"] in squash_of or c["sha"] in branch:
        continue
    c["pr"] = None
    direct.append(c)

unique = {}
for c in list(branch.values()) + direct:
    key = (c["ae"], c["at"], c["subj"])  # rebase/cherry-pick giữ nguyên ba giá trị này
    unique.setdefault(key, c)
work = list(unique.values())


def owner(c):
    if c["ae"] == "codex@users.noreply.github.com":
        return "trunganhpham19"  # mọi commit Codex đều nằm trên nhánh codex/* do trunganhpham19 mở PR
    return login_of(c["ae"], c["an"])


def category(path):
    base = path.rsplit("/", 1)[-1]
    ext = base.rsplit(".", 1)[-1].lower() if "." in base else ""
    if base in ("package-lock.json", "next-env.d.ts") or ext in (
        "png", "jpg", "jpeg", "gif", "webp", "ico", "svg", "woff", "woff2", "ttf", "pdf", "mp4", "zip", "csv", "tsbuildinfo",
    ):
        return None
    if path.startswith(("tests/", "e2e/", "__tests__/")) or re.search(r"\.(test|spec)\.[tj]sx?$", path):
        return "test"
    if path.startswith(("docs/", "doc/")) or ext in ("md", "mdx"):
        return "docs"
    return "code"


def numstat(sha):
    res = collections.Counter()
    for line in git("show", "--numstat", "--format=", "--no-renames", sha).splitlines():
        parts = line.split("\t")
        if len(parts) != 3 or parts[0] == "-":
            continue
        cat = category(parts[2])
        if cat:
            res[cat + "+"] += int(parts[0])
            res[cat + "-"] += int(parts[1])
    return res


def numstat_renames(sha):
    """Như numstat nhưng để git phát hiện đổi tên, tránh tính di chuyển file thành viết mới."""
    res = collections.Counter()
    for line in git("show", "--numstat", "--format=", "-M", sha).splitlines():
        parts = line.split("\t")
        if len(parts) != 3 or parts[0] == "-":
            continue
        path = re.sub(r"\{[^{}]* => ([^{}]*)\}", r"\1", parts[2]).split(" => ")[-1].replace("//", "/")
        cat = category(path)
        if cat:
            res[cat + "+"] += int(parts[0])
            res[cat + "-"] += int(parts[1])
    return res


def period(ts):
    d = datetime.fromtimestamp(ts, VN).date().isoformat()
    for name, end in (("S0", "2026-11-03"), ("S1", "2026-11-17"), ("S2", "2026-12-01"), ("S3", "2026-12-08"),
                      ("09-16/12", "2026-12-16"), ("S4", "2026-12-31")):
        if d <= end:
            return name


stats = collections.defaultdict(collections.Counter)
per_period = collections.defaultdict(collections.Counter)
big = []
for c in work:
    who = owner(c)
    stats[who]["commits"] += 1
    ns = numstat_renames(c["sha"])
    stats[who].update(ns)
    per_period[who][period(c["at"])] += 1
    big.append((ns["code+"] + ns["test+"] + ns["docs+"], who, c["sha"][:7], c["pr"], c["subj"][:70]))

# --- 2. Theo main (squash ghi công cho người mở PR) ---
main_stats = collections.defaultdict(collections.Counter)
for c in main:
    if len(c["parents"]) > 1:
        continue
    who = login_of(c["ae"], c["an"])
    main_stats[who]["commits"] += 1
    main_stats[who].update(numstat_renames(c["sha"]))

# --- 3. PR ---
pr = collections.defaultdict(collections.Counter)
for p in pulls:
    u = p["user"]["login"]
    pr[u]["opened"] += 1
    if p["merged_at"]:
        pr[u]["merged"] += 1
    elif p["state"] == "closed":
        pr[u]["closed_unmerged"] += 1
    else:
        pr[u]["open"] += 1

# --- 4. Issue ---
issues = [x for x in load("issues_p*.json") if "pull_request" not in x]
iss = collections.defaultdict(collections.Counter)
for x in issues:
    names = [a["login"] for a in x["assignees"]]
    for a in names:
        iss[a]["assigned"] += 1
        iss[a]["share"] += 1 / len(names)
        if len(names) == 1:
            iss[a]["solo"] += 1
    if x["closed_by"]:
        iss[x["closed_by"]["login"]]["closed"] += 1

print("== Tổng: commit trên main", len(main), "| không tính merge", sum(1 for c in main if len(c["parents"]) == 1),
      "| commit gốc duy nhất", len(work), "| PR", len(pulls), "merged", len(merged), "| issue", len(issues))
print("== Tác giả ngoài danh sách:", {w: s["commits"] for w, s in stats.items() if w not in MEMBERS})
cols = ["commits", "code+", "code-", "test+", "test-", "docs+", "docs-"]
print("\n== Commit gốc (nhánh PR + commit thẳng)")
print("login", *cols, sep="\t")
for m in MEMBERS:
    print(m, *[stats[m][c] for c in cols], sep="\t")
print("\n== Theo main (squash)")
for m in MEMBERS:
    print(m, *[main_stats[m][c] for c in cols], sep="\t")
print("\n== PR: opened merged closed_unmerged open")
for m in MEMBERS + ["dependabot[bot]"]:
    print(m, pr[m]["opened"], pr[m]["merged"], pr[m]["closed_unmerged"], pr[m]["open"], sep="\t")
print("\n== Issue: assigned solo share closed_by")
for m in MEMBERS:
    print(m, iss[m]["assigned"], iss[m]["solo"], round(iss[m]["share"], 1), iss[m]["closed"], sep="\t")
print("\n== Commit gốc theo giai đoạn (giờ VN)")
periods = ["S0", "S1", "S2", "S3", "09-16/12", "S4"]
print("login", *periods, "đầu", "cuối", sep="\t")
for m in MEMBERS:
    mine = sorted(c["at"] for c in work if owner(c) == m)
    f = lambda t: datetime.fromtimestamp(t, VN).strftime("%d/%m")
    print(m, *[per_period[m][p] for p in periods], f(mine[0]) if mine else "-", f(mine[-1]) if mine else "-", sep="\t")
print("\n== 15 commit lớn nhất (dòng thêm)")
for row in sorted(big, reverse=True)[:15]:
    print(*row, sep="\t")
print("\n== PR có tác giả commit khác người mở")
for p in merged:
    authors = pr_commit_authors.get(p["number"], {})
    others = {a: k for a, k in authors.items() if a != p["user"]["login"]}
    if others:
        print(p["number"], p["user"]["login"], dict(authors))

reviews = {m: json.load(open(f"{GH}/search_reviewed_{m}.json"))["total_count"] for m in MEMBERS}
shares = {
    "commit": {m: stats[m]["commits"] for m in MEMBERS},
    "pr_merged": {m: pr[m]["merged"] for m in MEMBERS},
    "review": reviews,
    "dong_code_test": {m: stats[m]["code+"] + stats[m]["test+"] for m in MEMBERS},
}
print("\n== Tỷ lệ % theo từng chỉ số (và trung bình cộng 4 chỉ số)")
print("login", *shares, "trung_binh", sep="\t")
for m in MEMBERS:
    vals = [100 * d[m] / sum(d.values()) for d in shares.values()]
    print(m, *[f"{v:.1f}" for v in vals], f"{sum(vals)/len(vals):.1f}", sep="\t")
print("tổng", *[sum(d.values()) for d in shares.values()], sep="\t")
codex = [c for c in work if c["ae"] == "codex@users.noreply.github.com"]
print("commit Codex:", len(codex), "dòng code+test thêm:", sum(numstat_renames(c["sha"])["code+"] + numstat_renames(c["sha"])["test+"] for c in codex))
ai = collections.Counter()
for c in work:
    body = git("log", "-1", "--format=%B", c["sha"]).lower()
    if "co-authored-by: claude" in body or "co-authored-by: copilot" in body or "co-authored-by: codex" in body:
        ai[owner(c)] += 1
print("commit có co-author AI:", dict(ai))

print("\n== Số PR của người khác đã review (search reviewed-by, -author)", reviews)
seen = set()
for m in MEMBERS:
    seen |= {i["number"] for i in json.load(open(f"{GH}/search_reviewed_{m}.json"))["items"]}
nums = {p["number"] for p in merged}
print("PR merged có người khác review:", len(nums & seen), "/", len(nums), "| không có:", sorted(nums - seen))
print("tổng code+test thêm, gồm cả docs:", {m: stats[m]["code+"] + stats[m]["test+"] + stats[m]["docs+"] for m in MEMBERS})

# So với tải theo cặp trong kế hoạch: chỉ lấy công việc tới tag v1.0.0 (kế hoạch 217 SP dừng ở bản này)
v1_at = int(git("log", "-1", "--format=%at", "v1.0.0").strip())
pairs = {"P1": ["Duc140610", "dungbim49"], "P2": ["bv09", "Smo1brainer"], "P3": ["DucHieu111", "QuocAnh-Nguyen"], "P4": ["tt-dat", "trunganhpham19"]}
v1 = collections.defaultdict(collections.Counter)
for c in work:
    if c["at"] <= v1_at:
        ns = numstat_renames(c["sha"])
        v1[owner(c)]["commits"] += 1
        v1[owner(c)]["lines"] += ns["code+"] + ns["test+"]
tc, tl = sum(v["commits"] for v in v1.values()), sum(v["lines"] for v in v1.values())
print("\n== Tới v1.0.0: tỷ lệ commit và dòng code+test theo cặp")
for name, ms in pairs.items():
    c = sum(v1[m]["commits"] for m in ms)
    l = sum(v1[m]["lines"] for m in ms)
    print(name, c, f"{100*c/tc:.1f}%", l, f"{100*l/tl:.1f}%", {m: (v1[m]["commits"], v1[m]["lines"]) for m in ms})
