"""DR09: phân tích đóng góp theo các prompt của tài liệu hướng dẫn.

Chạy: python3 -I phan_tich.py <gitlog_full.txt> <repo clone mới> <repo có refs/review/pr-N> <thư mục JSON GitHub>
Chỉ đọc git log/show. Không in địa chỉ email.

Chuẩn bị đầu vào:
- gitlog_full.txt: lệnh ở mục B2 của dr09-1.md.
- repo có refs/review/pr-N: git fetch origin '+refs/pull/*/head:refs/review/pr-*'
- thư mục JSON: pulls_p*.json (GET /repos/BTL-IT3180/gearloop/pulls?state=all&per_page=100)
  và search_reviewed_<login>.json (GET /search/issues?q=repo:BTL-IT3180/gearloop+type:pr+reviewed-by:<login>+-author:<login>).
"""
import collections
import datetime
import glob
import json
import re
import subprocess
import sys

LOG, REPO, PRREPO, GH = sys.argv[1:5]
TIP = "10b1095"

PEOPLE = ["Lê Anh Dũng", "Nguyễn Hồng Đức", "Nguyễn Quốc Anh", "Nguyễn Quốc Bảo",
          "Phạm Trung Anh", "Trần Nguyên Hoàng", "Trần Tiến Đạt", "Vũ Đức Hiếu"]
# Gộp bí danh theo tên tác giả (đã kiểm bằng email trùng ở B1).
ALIAS = {
    "Duc140610": "Nguyễn Hồng Đức", "DucNg": "Nguyễn Hồng Đức",
    "dungbim49": "Lê Anh Dũng",
    "QuocAnh-Nguyen": "Nguyễn Quốc Anh", "Quoc Anh": "Nguyễn Quốc Anh",
    "bvo9": "Nguyễn Quốc Bảo", "bv09": "Nguyễn Quốc Bảo",
    "Trần Nguyên Hoàng": "Trần Nguyên Hoàng", "unknown": "Trần Nguyên Hoàng", "Smo1brainer": "Trần Nguyên Hoàng",
    "DucHieu111": "Vũ Đức Hiếu", "Vũ Đức HIếu": "Vũ Đức Hiếu",
    "tt-dat": "Trần Tiến Đạt", "Tran Tien Dat": "Trần Tiến Đạt",
    "trunganhpham19": "Phạm Trung Anh", "Trung Anh": "Phạm Trung Anh", "Phạm Trung Anh": "Phạm Trung Anh",
    "Codex": "Codex (tác nhân AI)",
}
LOGIN = {"Nguyễn Hồng Đức": "Duc140610", "Lê Anh Dũng": "dungbim49", "Nguyễn Quốc Anh": "QuocAnh-Nguyen",
         "Nguyễn Quốc Bảo": "bv09", "Trần Nguyên Hoàng": "Smo1brainer", "Vũ Đức Hiếu": "DucHieu111",
         "Trần Tiến Đạt": "tt-dat", "Phạm Trung Anh": "trunganhpham19"}
BY_LOGIN = {v: k for k, v in LOGIN.items()}
CATS = ["Backend", "Frontend", "Test", "Tài liệu", "Cấu hình", "Sinh tự động, ảnh SVG"]


def who(name):
    return ALIAS.get(name, name)


def git(repo, *args):
    return subprocess.run(["git", "-C", repo, *args], check=True, capture_output=True, text=True).stdout


def new_path(p):
    p = re.sub(r"\{[^{}]* => ([^{}]*)\}", r"\1", p)
    return p.split(" => ")[-1].replace("//", "/")


def category(p):
    base = p.rsplit("/", 1)[-1]
    if base in ("package-lock.json", "next-env.d.ts") or base.endswith(".svg"):
        return "Sinh tự động, ảnh SVG"
    if p.startswith(("tests/", "e2e/")) or re.search(r"\.(test|spec)\.[tj]sx?$", p):
        return "Test"
    if p.startswith(".github/"):
        return "Cấu hình"
    if p.startswith(("docs/", "doc/")) or p.endswith((".md", ".mdx", ".puml")):
        return "Tài liệu"
    if p.startswith(("src/app/api/", "src/server/", "src/lib/", "src/db/", "prisma/")) or p == "src/middleware.ts":
        return "Backend"
    if p.startswith(("src/", "public/")):
        return "Frontend"
    return "Cấu hình"


# ---------- đọc gitlog_full.txt ----------
commits = []
for line in open(LOG, encoding="utf-8").read().split("\n"):
    if line.startswith("COMMIT|"):
        _, h, an, _ae, ad, subj = line.split("|", 5)
        commits.append(dict(h=h, who=who(an), date=datetime.date.fromisoformat(ad), subj=subj, files=[]))
    elif line.strip():
        a, d, p = line.split("\t", 2)
        commits[-1]["files"].append((0 if a == "-" else int(a), 0 if d == "-" else int(d), new_path(p)))


def table(head, rows):
    print("| " + " | ".join(head) + " |")
    print("| " + " | ".join(["---"] + ["---:"] * (len(head) - 1)) + " |")
    for r in rows:
        print("| " + " | ".join(str(x) for x in r) + " |")
    print()


def vn(n):
    return f"{n:,}".replace(",", ".")


print("== B3.1 Tổng hợp theo thành viên (mọi file)", len(commits), "commit")
rows = []
for p in PEOPLE:
    cs = [c for c in commits if c["who"] == p]
    fs = [f for c in cs for f in c["files"]]
    add, dele = sum(f[0] for f in fs), sum(f[1] for f in fs)
    gen = sum(f[0] for f in fs if category(f[2]) == "Sinh tự động, ảnh SVG")
    rows.append([p, len(cs), vn(add), vn(dele), vn(add - dele), len({f[2] for f in fs}), vn(add - gen),
                 f"{min(c['date'] for c in cs):%d/%m}–{max(c['date'] for c in cs):%d/%m}"])
table(["Thành viên", "Commit", "Dòng thêm", "Dòng xóa", "Net", "File đã chạm", "Thêm, bỏ file sinh tự động và SVG", "Thời gian"], rows)

print("== B3.2 Dòng thêm theo loại việc")
rows = []
for p in PEOPLE:
    t = collections.Counter()
    for c in commits:
        if c["who"] == p:
            for a, _d, path in c["files"]:
                t[category(path)] += a
    rows.append([p] + [vn(t[k]) for k in CATS])
table(["Thành viên"] + CATS, rows)

print("== B3.2b Số commit theo tiền tố message")
kinds = ["feat", "fix", "docs", "test", "refactor", "chore/ci/build", "khác"]


def kind(s):
    m = re.match(r"(feat|fix|docs|test|refactor|chore|ci|build)\b", s, re.I)
    if not m:
        return "khác"
    k = m.group(1).lower()
    return "chore/ci/build" if k in ("chore", "ci", "build") else k


table(["Thành viên"] + kinds,
      [[p] + [sum(c["who"] == p and kind(c["subj"]) == k for c in commits) for k in kinds] for p in PEOPLE])

print("== B3.3 Commit theo tuần (ngày ghi là thứ Hai đầu tuần)")
monday = lambda d: d - datetime.timedelta(days=d.weekday())
first, last = monday(min(c["date"] for c in commits)), monday(max(c["date"] for c in commits))
weeks = [first + datetime.timedelta(weeks=i) for i in range((last - first).days // 7 + 1)]
table(["Thành viên"] + [f"{w:%d/%m}" for w in weeks] + ["Số tuần có commit"],
      [[p] + (lambda n: n + [sum(1 for x in n if x)])([sum(c["who"] == p and monday(c["date"]) == w for c in commits) for w in weeks])
       for p in PEOPLE])

print("== B3.4 10 commit đổi nhiều dòng nhất")
big = sorted(commits, key=lambda c: -sum(a + d for a, d, _ in c["files"]))[:10]
table(["Commit", "Tác giả trên main", "Thêm", "Xóa", "Trong đó SVG/lock thêm", "Mô tả"],
      [[c["h"], c["who"], vn(sum(f[0] for f in c["files"])), vn(sum(f[1] for f in c["files"])),
        vn(sum(f[0] for f in c["files"] if category(f[2]) == "Sinh tự động, ảnh SVG")), c["subj"].replace("|", "/")] for c in big])
neg = [c for c in commits if sum(a - d for a, d, _ in c["files"]) < -200]
print("commit net âm quá 200 dòng:", [(c["h"], c["who"], sum(a - d for a, d, _ in c["files"]), c["subj"]) for c in neg])
print()


# ---------- B4 ----------
def grade(s):
    core = re.sub(r"^(feat|fix|docs|test|refactor|chore|ci|build|scrum|debug)(\([^)]*\))?!?:\s*", "", s, flags=re.I)
    core = re.sub(r"(\s*\([^)]*#\d+\))+\s*$", "", core).strip()
    if len(core) < 10 or core.lower() in {"fix", "update", "ok", "sửa code"}:
        return "Mơ hồ"
    if not re.match(r"(feat|fix|docs|test|refactor|chore|ci|build)(\([^)]*\))?!?:", s, re.I):
        return "Tạm được"
    return "Rõ ràng"


print("== B4 Chất lượng commit message")
grades = ["Rõ ràng", "Tạm được", "Mơ hồ"]
table(["Thành viên"] + grades, [[p] + [sum(c["who"] == p and grade(c["subj"]) == g for c in commits) for g in grades] for p in PEOPLE])
tot = collections.Counter(grade(c["subj"]) for c in commits)
print({g: f"{tot[g]} ({tot[g] / len(commits):.0%})" for g in grades})
for c in commits:
    if grade(c["subj"]) != "Rõ ràng":
        print(f"  [{grade(c['subj'])}] {c['who']}: {c['subj']}  ({c['h']})")
print()

# ---------- GitHub + nhánh PR ----------
pulls = {}
for f in glob.glob(f"{GH}/pulls_p*.json"):
    for x in json.load(open(f)):
        pulls[x["number"]] = x
reviewed = {}
for p, login in LOGIN.items():
    nums = set()
    for f in glob.glob(f"{GH}/search_reviewed_{login}*.json"):
        j = json.load(open(f))
        nums |= {i["number"] for i in (j.get("items", []) if isinstance(j, dict) else j)}
    reviewed[p] = nums

FMT = "%x1e%H%x1f%an%x1f%at%x1f%s"


def history(repo, *rev, extra=()):
    out = []
    for rec in git(repo, "log", "--reverse", "--topo-order", "--no-merges", f"--format={FMT}", *extra, *rev).split("\x1e")[1:]:
        head, _, body = rec.partition("\n")
        sha, an, at, subj = head.split("\x1f")
        out.append(dict(sha=sha, who=who(an), at=int(at), subj=subj, body=body))
    return out


squash = {x["merge_commit_sha"]: n for n, x in pulls.items() if x["merged_at"]}
branch = {}
for n, x in pulls.items():
    if x["merged_at"]:
        branch[n] = history(PRREPO, f"{x['merge_commit_sha']}^..refs/review/pr-{n}", extra=("--numstat",))

print("== C.a Commit gốc trên nhánh PR (cộng commit thẳng vào main)")
main = history(PRREPO, TIP, extra=("--numstat",))
in_branch = {c["sha"] for v in branch.values() for c in v}
merges = set(git(PRREPO, "rev-list", "--merges", TIP).split())
work = {}
for c in [c for v in branch.values() for c in v] + [c for c in main if c["sha"] not in squash and c["sha"] not in in_branch and c["sha"] not in merges]:
    work.setdefault((c["who"], c["at"], c["subj"]), c)
rows = []
for p in PEOPLE + ["Codex (tác nhân AI)"]:
    cs = [c for c in work.values() if c["who"] == p]
    add = sum(int(a) for c in cs for a, d, path in (l.split("\t", 2) for l in c["body"].split("\n") if l.strip())
              if a != "-" and category(new_path(path)) != "Sinh tự động, ảnh SVG")
    n_main = sum(c["who"] == p for c in commits)
    rows.append([p, n_main, len(cs), vn(add)])
table(["Thành viên", "Commit trên main", "Commit gốc trên nhánh", "Dòng thêm trên nhánh (bỏ file sinh tự động, SVG)"], rows)
print("tổng commit gốc", len(work))
print()

print("== C.b PR có tác giả commit trên nhánh khác tác giả commit squash trên main")
main_author = {c["sha"]: c["who"] for c in main}
rows = []
for n in sorted(branch):
    m = main_author.get(pulls[n]["merge_commit_sha"])
    cnt = collections.Counter(c["who"] for c in branch[n])
    if m and set(cnt) - {m}:
        rows.append([f"#{n}", BY_LOGIN.get(pulls[n]["user"]["login"], pulls[n]["user"]["login"]), m,
                     ", ".join(f"{k} {v}" for k, v in cnt.most_common())])
table(["PR", "Người mở", "Tác giả trên main", "Tác giả commit trên nhánh"], rows)


# ---------- Đối chiếu bảng khai ----------
def owners_main():
    own = {}
    for c in history(REPO, "main", extra=("--name-status", "-M")):
        for line in c["body"].split("\n"):
            if not line.strip():
                continue
            parts = line.split("\t")
            if parts[0].startswith("R"):
                own[parts[2]] = own.pop(parts[1], (c["who"], c["sha"]))
            elif parts[0] == "A":
                own[parts[1]] = (c["who"], c["sha"])
            elif parts[0] == "D":
                own.pop(parts[1], None)
    return own


own = owners_main()


def original(path):
    person, sha = own[path]
    n = squash.get(sha)
    if n:
        for c in history(PRREPO, f"{sha}^..refs/review/pr-{n}", extra=("--name-status", "-M")):
            if any(l.split("\t")[0] in ("A",) and l.split("\t")[-1] == path for l in c["body"].split("\n") if l.strip()):
                return c["who"]
    return person


files = git(REPO, "ls-files").split("\n")
read = lambda f: open(f"{REPO}/{f}", encoding="utf-8", errors="ignore").read()
routes = [f for f in files if re.match(r"src/app/api/.*route\.ts$", f)]
n_methods = {f: len(re.findall(r"export\s+(?:async\s+function|const|function)\s+(GET|POST|PUT|PATCH|DELETE)\b", read(f))) for f in routes}
pages = [f for f in files if re.match(r"src/app/.*page\.tsx$", f)]
tests = [f for f in files if re.search(r"\.(test|spec)\.tsx?$", f)]
models = re.findall(r"^model\s+(\w+)", read("prisma/schema.prisma"), re.M)


def model_owner(name, repo, *rev):
    for c in history(repo, *rev, extra=("-p", "--", "prisma/schema.prisma")):
        if re.search(rf"^\+model\s+{name}\b", c["body"], re.M):
            return c["who"], c["sha"]
    return None, None


mm, mo = collections.Counter(), collections.Counter()
for name in models:
    person, sha = model_owner(name, REPO, "main")
    mm[person] += 1
    n = squash.get(sha)
    if n:
        person = model_owner(name, PRREPO, f"{sha}^..refs/review/pr-{n}")[0] or person
    mo[person] += 1

DECLARED = {  # cột E, F, G, H, I của sheet "Thành viên & Đóng góp"
    "Lê Anh Dũng": (24, 9, 3, 17, 16), "Nguyễn Hồng Đức": (33, 1, 2, 3, 10), "Nguyễn Quốc Anh": (28, 11, 3, 0, 17),
    "Nguyễn Quốc Bảo": (10, 14, 7, 0, 17), "Phạm Trung Anh": (11, 3, 2, 1, 11), "Trần Nguyên Hoàng": (1, 3, 2, 0, 5),
    "Trần Tiến Đạt": (11, 3, 1, 3, 11), "Vũ Đức Hiếu": (23, 1, 1, 0, 9),
}
owner_m = {f: own[f][0] for f in routes + pages + tests}
owner_o = {f: original(f) for f in routes + pages + tests}
print("== D.a Số khai và số đo")


def who_method(path, method):
    recs = git(REPO, "log", "--follow", "--no-merges", "--format=%x1e%an", "-p", "--", path).split("\x1e")[1:]
    for r in reversed(recs):
        an, _, body = r.partition("\n")
        if re.search(rf"^\+\s*export\s+(?:async\s+function|const|function)\s+{method}\b", body, re.M):
            return who(an)


by_method = collections.Counter()
for f in routes:
    for m_ in re.findall(r"export\s+(?:async\s+function|const|function)\s+(GET|POST|PUT|PATCH|DELETE)\b", read(f)):
        by_method[who_method(f, m_)] += 1
by_migration = collections.Counter()
for f in files:
    if re.match(r"prisma/migrations/.*/migration\.sql$", f):
        n_tables = len(re.findall(r"^CREATE TABLE", read(f), re.M))
        if n_tables:
            author = git(REPO, "log", "--diff-filter=A", "--format=%an", "--", f).strip().split("\n")[-1]
            by_migration[who(author)] += n_tables
rows1, rows2 = [], []
for p in PEOPLE + ["Codex (tác nhân AI)"]:
    d = DECLARED.get(p, ("—",) * 5)
    rows1.append([p, d[0], sum(c["who"] == p for c in commits), d[2], sum(owner_m[f] == p for f in pages),
                  d[4], sum(owner_m[f] == p for f in tests)])
    rows2.append([p, d[1], sum(n_methods[f] for f in routes if owner_m[f] == p), by_method[p],
                  sum(n_methods[f] for f in routes if owner_o[f] == p), d[3], by_migration[p], mm[p]])
table(["Thành viên", "Commit: khai", "đo", "Trang UI: khai", "đo", "File test: khai", "đo"], rows1[:-1])
table(["Thành viên", "HTTP method: khai", "theo người tạo file (main)", "theo người viết hàm (main)",
       "theo người tạo file (nhánh PR)", "Bảng DB: khai", "theo migration tạo bảng", "theo model trong schema"], rows2)
print("tổng đo trên main:", len(commits), sum(n_methods.values()), len(pages), len(models), len(tests),
      "| file trong tests/report:", sum(f.startswith("tests/report/") for f in files))
print("file khác tác giả giữa main và nhánh PR:")
for f in routes + pages + tests:
    if owner_m[f] != owner_o[f]:
        print(f"  {f}: main={owner_m[f]} | nhánh={owner_o[f]}")
print()

# Mỗi dòng: người khai, loại ("làm" hoặc "review"), số PR nêu trong cột "Đóng góp chính"
CLAIMS = {
    "Nguyễn Quốc Anh": {"làm": [199, 221, 230, 464, 465, 466, 467, 468]},
    "Nguyễn Hồng Đức": {"làm": [182, 186, 250, 362, 399, 453, 454, 461, 462, 477, 478]},
    "Lê Anh Dũng": {"làm": [184, 185, 193, 196, 207, 208, 215, 216, 217, 218, 219, 230, 231, 241, 247, 248, 377, 379, 400, 401, 402, 463, 477],
                    "review": [237, 251, 252, 253, 337, 353, 375, 465, 468, 473, 475, 479]},
    "Nguyễn Quốc Bảo": {"làm": [214, 236, 253, 254, 373, 404, 405, 406, 473, 475, 479]},
    "Trần Nguyên Hoàng": {"làm": [221]},
    "Vũ Đức Hiếu": {"làm": [238, 239, 240, 397, 476]},
    "Trần Tiến Đạt": {"làm": [383, 390, 392]},
    "Phạm Trung Anh": {"làm": [212, 213, 232, 233, 393, 395, 403, 469, 470, 471]},
}
print("== D.b PR nêu trong cột 'Đóng góp chính'")


def pr_authors(n):
    x = pulls[n]
    m = x["merge_commit_sha"]
    direct_ = collections.Counter(c["who"] for c in branch[n])
    if not direct_:  # PR xếp chồng, gộp bằng merge: lấy commit mang số issue của PR
        issue = re.search(r"\(#(\d+)\)\s*$", x["title"]).group(1)
        direct_ = collections.Counter(c["who"] for c in main if c["subj"].endswith(f"(#{issue})") and c["sha"] not in merges)
    extra_ = set()
    for line in git(PRREPO, "log", "--merges", "--format=%an", f"{m}^..refs/review/pr-{n}").split("\n"):
        if line:
            extra_.add(who(line))
    for line in git(PRREPO, "log", "-1", "--format=%(trailers:key=Co-authored-by,valueonly)", m).split("\n"):
        if line:
            extra_.add(who(line.split(" <")[0]))
    return direct_, extra_


rows = []
for p, d in CLAIMS.items():
    res = collections.OrderedDict()
    for typ, nums in d.items():
        for n in nums:
            x = pulls[n]
            if typ == "review":
                res.setdefault("Khai review, có review trên GitHub" if n in reviewed[p] else "Khai review, không thấy review", []).append(n)
                continue
            if not x["merged_at"]:
                res.setdefault("PR đóng, không merge", []).append(n)
                continue
            cnt, extra_ = pr_authors(n)
            if p in cnt:
                key = "Có commit trên nhánh"
            elif p in extra_:
                key = "Đồng tác giả (dòng Co-authored-by hoặc merge commit)"
            else:
                key = ("Không có commit; " + ("người mở PR, " if BY_LOGIN.get(x["user"]["login"]) == p else "")
                       + ("có review; " if n in reviewed[p] else "")
                       + "commit của " + ", ".join(cnt))
            res.setdefault(key, []).append(n)
    for k, v in res.items():
        rows.append([p, " ".join(f"#{n}" for n in v), k])
table(["Người khai", "PR", "Git và GitHub cho thấy"], rows)
print("số PR của người khác đã review:", {p: len(v) for p, v in reviewed.items()})
ec = git(REPO, "log", "-1", "--format=%an|%s", "ec69e7a").strip().split("|")
print("ec69e7a:", who(ec[0]), "|", ec[1])
