# Chạy lại kiểm thử AC

Cần một bản FulfillOps riêng, bỏ đi được (kịch bản ghi dữ liệu và tạo trigger tạm trong CSDL):

- backend ở `127.0.0.1:23000`, cho phép origin `http://localhost:25173`;
- PostgreSQL trong container tên `ur02-postgres`, user và database `fulfillops`;
- đã migrate, seed; có tài khoản `admin` và `coordinator01` dùng cùng một mật khẩu thử.

Tạo file `env` cạnh kịch bản (không commit):

```
FULFILLOPS_DEMO_PASSWORD=<mật khẩu tài khoản thử>
```

Rồi chạy:

```bash
mkdir -p out
node pbi05.mjs && node pbi06.mjs && node pbi07.mjs && node pbi08.mjs && node extra.mjs
```

Kết quả nằm trong `out/*.json`. `pbi07.mjs` và `extra.mjs` mỗi kịch bản chờ hơn một phút cho đơn quá hạn giao.
