// Preload hook chỉ dùng để quan sát: đếm số lần `new PrismaClient()` chạy trong tiến trình.
// Không sửa mã nguồn sản phẩm; nạp bằng NODE_OPTIONS="--require <file này>".
const Module = require("module");
const originalLoad = Module._load;
const patched = new WeakMap();
let count = 0;

Module._load = function (request, parent, isMain) {
  const exported = originalLoad.apply(this, arguments);
  if (request !== "@prisma/client" || !exported || !exported.PrismaClient) return exported;
  if (!patched.has(exported)) {
    const Base = exported.PrismaClient;
    class Counted extends Base {
      constructor(...args) {
        super(...args);
        count += 1;
        const caller = (new Error().stack.split("\n")[2] || "").trim();
        process.stdout.write(`[prisma-count] #${count} pid=${process.pid} ${caller}\n`);
      }
    }
    patched.set(
      exported,
      new Proxy(exported, { get: (target, key) => (key === "PrismaClient" ? Counted : target[key]) }),
    );
  }
  return patched.get(exported);
};
