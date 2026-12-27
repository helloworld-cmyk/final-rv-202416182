# Nhật ký 169 phép kiểm AC (26–27/12/2026, commit f7e18da)

Dữ liệu đều là dữ liệu thử trên CSDL riêng. `q` là tồn thực, `r` là lượng giữ. Phần sau dấu `::` là phản hồi hoặc dữ liệu đọc lại (cắt ở 300 ký tự).

## AC-14.1 — Đạt

- ĐẠT: sửa thông tin, dòng hàng, số lượng, đơn giá của đơn DRAFT :: `200`
- ĐẠT: tổng tiền và dòng hàng đúng :: `{"row":{"status":"DRAFT","version":2,"total":650000,"recipient_phone":"0900000000","delivery_address":"Địa chỉ thử UR02","recipient_name":"Tên đã sửa","closed_short_at":null,"cancel_reason":null},"its":[{"product_id":"e661ca7a-3a97-4afb-a39b-6f09b9980b1b","q":5,"price":120000},{"product_id":"967737a`
- ĐẠT: không phát sinh giữ tồn :: `{"s":{"q":500,"r":0},"a":[]}`

## AC-14.2 — Đạt

- ĐẠT: ép lỗi khi ghi audit_logs: rollback hết, đơn còn DRAFT :: `{"http":500,"row":"DRAFT","st":{"q":10,"r":0},"a":0}`
- ĐẠT: ép lỗi khi ghi warehouse_tasks: rollback hết, đơn còn DRAFT :: `{"http":500,"row":"DRAFT","st":{"q":10,"r":0},"a":0}`
- ĐẠT: xác nhận: CONFIRMED + 1 lô HELD + 1 nhiệm vụ :: `{"http":"200","a":[{"id":"51144847-ee07-42d3-8e86-bd154b003e7e","status":"HELD","warehouse_id":"907beb46-e7b6-40d9-891d-522eb3172679","origin_allocation_id":null,"task":"PENDING","task_id":"821adb79-678f-4064-875b-37bc33dc12eb","assignee_id":null,"task_version":1}]}`
- ĐẠT: ghi RESERVE và AuditLog, chưa trừ tồn :: `{"m":[{"t":"RESERVE","q":0,"r":4,"w":"907beb46-e7b6-40d9-891d-522eb3172679"}],"au":["ORDER_CREATED","ALLOCATION_RESERVED","ORDER_CONFIRMED"],"s":{"q":10,"r":4}}`

## AC-14.3 — Đạt

- ĐẠT: từ chối sửa tên người nhận sau xác nhận :: `409 ORDER_FULFILLMENT_LOCKED “Sau xác nhận chỉ có thể sửa điện thoại và địa chỉ giao.”`
- ĐẠT: từ chối sửa hạn giao sau xác nhận :: `409 ORDER_FULFILLMENT_LOCKED “Sau xác nhận chỉ có thể sửa điện thoại và địa chỉ giao.”`
- ĐẠT: từ chối sửa số lượng sau xác nhận :: `409 ORDER_FULFILLMENT_LOCKED “Sau xác nhận chỉ có thể sửa điện thoại và địa chỉ giao.”`
- ĐẠT: từ chối sửa sản phẩm sau xác nhận :: `409 ORDER_FULFILLMENT_LOCKED “Sau xác nhận chỉ có thể sửa điện thoại và địa chỉ giao.”`
- ĐẠT: từ chối sửa đơn giá sau xác nhận :: `409 ORDER_FULFILLMENT_LOCKED “Sau xác nhận chỉ có thể sửa điện thoại và địa chỉ giao.”`
- ĐẠT: sửa SĐT, địa chỉ khi đã có vận đơn nháp; tăng phiên bản đơn và vận đơn; ghi AuditLog :: `{"http":"200","ov":2,"nv":3,"sv":1,"nsv":2}`
- ĐẠT: thiếu lý do bị từ chối :: `422 VALIDATION_FAILED “Dữ liệu cập nhật đơn hàng không hợp lệ.”`
- ĐẠT: expected_version cũ bị từ chối :: `409 CONCURRENT_UPDATE “Đơn hàng đã được thay đổi bởi phiên làm việc khác.”`
- ĐẠT: địa chỉ rỗng bị từ chối :: `422 VALIDATION_FAILED “Dữ liệu cập nhật đơn hàng không hợp lệ.”`
- ĐẠT: SĐT chuỗi rỗng bị từ chối :: `422 VALIDATION_FAILED “Dữ liệu cập nhật đơn hàng không hợp lệ.” | SĐT trong DB: "0911111111"`
- ĐẠT: SĐT null bị từ chối :: `422 VALIDATION_FAILED “Cần phiên bản đơn hiện tại và không được xóa số điện thoại.” | SĐT trong DB: "0911111111"`
- ĐẠT: vai trò không phải điều phối (ur02staff) bị từ chối :: `403 FORBIDDEN “Bạn không có quyền thực hiện yêu cầu này.”`
- ĐẠT: vai trò không phải điều phối (admin) bị từ chối :: `403 FORBIDDEN “Bạn không có quyền thực hiện yêu cầu này.”`
- ĐẠT: vẫn sửa được sau khi đối tác từ chối nhận :: `200`
- ĐẠT: sau bàn giao thành công thì từ chối sửa :: `409 ORDER_FULFILLMENT_LOCKED “Đơn đã bàn giao cho bên vận chuyển, không thể sửa thông tin nhận hàng.”`

## AC-14.4 — Đạt

- ĐẠT: hủy đơn đã xác nhận mà không có lý do bị từ chối :: `422 REASON_REQUIRED “Nhập lý do hủy đơn.”`
- ĐẠT: hủy nguyên tử đơn, lô, nhiệm vụ, vận đơn nháp :: `{"http":"200","al":[{"id":"c4c64135-d4a0-4c30-989b-1a0412a462df","status":"CANCELLED","warehouse_id":"a2111582-ddf0-4cba-9a51-b70b52a02b0c","origin_allocation_id":null,"task":"CANCELLED","task_id":"cda3db32-3286-42b4-bc72-454bdcc271e3","assignee_id":"e14166f6-822e-4090-a2ee-e8f3fbc9fb0b","task_versi`
- ĐẠT: nhả đúng lượng giữ (RELEASE), không cộng tồn thực tế :: `{"s":{"q":10,"r":0},"m":[{"t":"RESERVE","q":0,"r":3,"w":"a2111582-ddf0-4cba-9a51-b70b52a02b0c"},{"t":"RELEASE","q":0,"r":-3,"w":"a2111582-ddf0-4cba-9a51-b70b52a02b0c"}]}`
- ĐẠT: lý do nằm trong AuditLog :: `[["ORDER_CREATED",null],["ALLOCATION_RESERVED","Xác nhận đơn và giữ hàng"],["ORDER_CONFIRMED","Kho a2111582-ddf0-4cba-9a51-b70b52a02b0c đã giữ đủ hàng cho toàn bộ đơn."],["ORDER_CANCELLED","UR02 khách hủy"]]`
- ĐẠT: ép lỗi giữa giao dịch khi hủy đơn: giữ nguyên toàn bộ :: `{"http":500,"al":[{"id":"e5d4eb70-6aed-4d0a-a85c-c2f2a6a35570","status":"HELD","warehouse_id":"6b415cc8-87a1-4262-aca0-572c314827e4","origin_allocation_id":null,"task":"PENDING","task_id":"864ad205-d325-4865-9faa-2245cee6f232","assignee_id":null,"task_version":1}],"ship":"DRAFT","w":{"q":10,"r":4},"`

## AC-14.5 — Đạt

- ĐẠT: đơn đã có lô HANDED_OVER không hủy được :: `409 FULFILLMENT_ALREADY_ISSUED “Không thể hủy đơn vì một phần hàng đã xuất kho.”`

## AC-15.1 — Đạt

- ĐẠT: chỉ đánh giá kho active :: `{"keys":["order_id","order_code","calculated_at","reservation_created","can_confirm","distance_ranking","warehouses"]}`
- ĐẠT: phân biệt ENOUGH / SHORTAGE / UNKNOWN :: `{"enough":"ENOUGH","lack":"SHORTAGE","unknown":"UNKNOWN","sample":{"warehouse_id":"0493e711-6033-41c9-9ce2-60d6ac155794","warehouse_code":"ur02-w-6gv9-19","warehouse_name":"UR02 ur02-w-6gv9-19","status":"SHORTAGE","items":[{"product_code":"ur02-p-6gv9-1","product_name":"UR02 ur02-p-6gv9-1","unit":"c`
- ĐẠT: không đổi đơn/tồn, không tạo lô

## AC-15.2 — Đạt

- ĐẠT: chọn kho thiếu thì bị từ chối :: `409 INSUFFICIENT_AVAILABLE_STOCK “Kho không đủ tồn khả dụng cho toàn bộ lô.”`
- ĐẠT: điều phối tự chọn một kho đủ (không cần tọa độ) :: `200`

## AC-15.3 — Đạt

- ĐẠT: hai kho cộng lại đủ nhưng không kho nào đủ: đều SHORTAGE, không cho xác nhận :: `{"can_confirm":false,"mine":[{"warehouse_id":"45f948d5-5304-41ac-a45d-2dc2c708c5fe","warehouse_code":"ur02-w-6gv9-27","warehouse_name":"UR02 ur02-w-6gv9-27","status":"SHORTAGE","items":[{"product_code":"ur02-p-6gv9-29","product_name":"UR02 ur02-p-6gv9-29","unit":"cai","required_quantity":5,"availabl`
- ĐẠT: hiển thị phần thiếu theo từng dòng :: `{"warehouse_id":"45f948d5-5304-41ac-a45d-2dc2c708c5fe","warehouse_code":"ur02-w-6gv9-27","warehouse_name":"UR02 ur02-w-6gv9-27","status":"SHORTAGE","items":[{"product_code":"ur02-p-6gv9-29","product_name":"UR02 ur02-p-6gv9-29","unit":"cai","required_quantity":5,"available_quantity":3,"shortage_quant`
- ĐẠT: xác nhận bị từ chối, không tự chia :: `409 INSUFFICIENT_AVAILABLE_STOCK “Kho không đủ tồn khả dụng cho toàn bộ lô.”`
- ĐẠT: đường API cũ cũng không chia được hai kho :: `409 ORDER_STATE_CONFLICT “Chỉ đơn CONFIRMED mới được duyệt phân bổ.”`

## AC-16.1 — Đạt

- ĐẠT: kho ngừng hoạt động bị từ chối :: `409 WAREHOUSE_INACTIVE “Kho được chọn đã ngừng hoạt động.”`
- ĐẠT: kho thiếu một mặt hàng: không giữ gì :: `409 INSUFFICIENT_AVAILABLE_STOCK “Kho không đủ tồn khả dụng cho toàn bộ lô.”`
- ĐẠT: kho đủ: giữ tồn, tạo lô và nhiệm vụ, chưa trừ tồn thực tế :: `200`

## AC-16.2 — Đạt

- ĐẠT: 5 vòng hai đơn tranh tồn cuối: mỗi vòng đúng 1 đơn giữ được :: `{"good":5,"notes":[]}`
- ĐẠT: cùng một đơn xác nhận 3 lần song song: chỉ giữ một lần :: `{"once":3,"n2":[]}`

## AC-16.3 — Đạt một phần

- ĐẠT: thiếu lý do bị từ chối :: `422 REASON_REQUIRED “Nhập lý do phân bổ lại.”`
- ĐẠT: giữ kho mới, nhả kho cũ, không đổi tồn thực tế :: `{"http":"200","a":{"q":5,"r":0},"b":{"q":5,"r":5}}`
- ĐẠT: nhiệm vụ và vận đơn nháp cũ được cập nhật; có lý do trong lịch sử :: `{"old":{"id":"087b1f11-2176-42bf-91ee-96e452fb06c5","status":"CANCELLED","warehouse_id":"f35c3821-32ea-440c-9c36-0e705e42932e","origin_allocation_id":null,"task":"CANCELLED","task_id":"77ad03c8-e054-4e98-9dc3-3da2585ba7be","assignee_id":null,"task_version":2},"neu":{"id":"0dc2bc14-12fa-47e0-a37c-de1`
- **KHÔNG ĐẠT**: phân bổ lại lô giao bù chưa bàn giao :: `409 ORDER_ALREADY_HANDED_OVER “Đơn đã có hàng xuất kho hoặc bàn giao.”; kho mới đang giữ 0`
- ĐẠT: ép lỗi giữa giao dịch khi phân bổ lại: giữ nguyên toàn bộ :: `{"http":500,"al":[{"id":"10cf7cea-7773-4665-aa17-9cd4c408168a","status":"HELD","warehouse_id":"c4b4307f-c7b4-43f5-b9db-e83a20e4d73a","origin_allocation_id":null,"task":"PENDING","task_id":"2d71d58a-5130-4374-9a0d-aef33ec575f8","assignee_id":null,"task_version":1}],"ship":"DRAFT","w":{"q":10,"r":4},"`

## AC-16.4 — Đạt

- ĐẠT: phân bổ lại thất bại thì giữ nguyên phương án cũ :: `409 INSUFFICIENT_AVAILABLE_STOCK “Kho không đủ tồn khả dụng cho toàn bộ lô.”`
- ĐẠT: hủy lô bổ sung thiếu lý do bị từ chối :: `400 VALIDATION_ERROR “reason không hợp lệ.”`
- ĐẠT: hủy lô bổ sung: hủy nhiệm vụ và vận đơn nháp, nhả đúng một lần (3 yêu cầu song song) :: `{"res":["201","409 SUPPLEMENT_NOT_CANCELLABLE “Chỉ được hủy lô giao bù chưa bàn giao của đơn này.”","409 SUPPLEMENT_NOT_CANCELLABLE “Chỉ được hủy lô giao bù chưa bàn giao của đơn này.”"],"before":{"q":17,"r":2},"now":{"q":17,"r":0},"rel":[{"t":"RELEASE","q":0,"r":-2,"w":"7790ae3e-7764-4afd-b554-184f`
- ĐẠT: không hủy đơn gốc

## AC-17.1 — Đạt

- ĐẠT: điều phối tra cứu được nhân viên :: `200`
- ĐẠT: gán vào kho :: `200`
- ĐẠT: chuyển kho (mỗi người một kho) :: `200`
- ĐẠT: gỡ khỏi kho :: `200`
- ĐẠT: không gán vào kho đã ngừng :: `409 WAREHOUSE_INACTIVE “Không thể gán nhân viên vào kho ngừng hoạt động.”`
- ĐẠT: mỗi lần gán/chuyển/gỡ có AuditLog :: `["ADMIN_USER_CREATED","WAREHOUSE_STAFF_ASSIGNED","WAREHOUSE_STAFF_ASSIGNED","WAREHOUSE_STAFF_ASSIGNED"]`
- ĐẠT: quản trị không được gán kho :: `403 FORBIDDEN “Bạn không có quyền thực hiện yêu cầu này.”`
- ĐẠT: nhân viên kho không được gán kho :: `403 FORBIDDEN “Bạn không có quyền thực hiện yêu cầu này.”`

## AC-17.2 — Đạt

- ĐẠT: còn nhiệm vụ ASSIGNED: không chuyển, không gỡ được :: `409 STAFF_HAS_ACTIVE_TASKS “Không thể đổi kho khi nhân viên còn công việc chưa kết thúc.” / 409 STAFF_HAS_ACTIVE_TASKS “Không thể đổi kho khi nhân viên còn công việc chưa kết thúc.”`
- ĐẠT: còn nhiệm vụ IN_PROGRESS: không chuyển, không gỡ được :: `409 STAFF_HAS_ACTIVE_TASKS “Không thể đổi kho khi nhân viên còn công việc chưa kết thúc.” / 409 STAFF_HAS_ACTIVE_TASKS “Không thể đổi kho khi nhân viên còn công việc chưa kết thúc.”`
- ĐẠT: còn nhiệm vụ READY: không chuyển, không gỡ được :: `409 STAFF_HAS_ACTIVE_TASKS “Không thể đổi kho khi nhân viên còn công việc chưa kết thúc.” / 409 STAFF_HAS_ACTIVE_TASKS “Không thể đổi kho khi nhân viên còn công việc chưa kết thúc.”`
- ĐẠT: còn nhiệm vụ BLOCKED: không chuyển, không gỡ được :: `409 STAFF_HAS_ACTIVE_TASKS “Không thể đổi kho khi nhân viên còn công việc chưa kết thúc.” / 409 STAFF_HAS_ACTIVE_TASKS “Không thể đổi kho khi nhân viên còn công việc chưa kết thúc.”`
- ĐẠT: sau khi chuyển giao hết nhiệm vụ thì chuyển kho được :: `200`

## AC-18.1 — Đạt

- ĐẠT: từ chối phân công nhân viên kho khác :: `409 ASSIGNEE_WAREHOUSE_MISMATCH “Nhân viên nhận task phải đang hoạt động và thuộc đúng kho.”`
- ĐẠT: từ chối phân công tài khoản đã khóa :: `409 ASSIGNEE_WAREHOUSE_MISMATCH “Nhân viên nhận task phải đang hoạt động và thuộc đúng kho.”`
- ĐẠT: từ chối phân công nhân viên chưa gán kho :: `409 ASSIGNEE_WAREHOUSE_MISMATCH “Nhân viên nhận task phải đang hoạt động và thuộc đúng kho.”`
- ĐẠT: từ chối phân công tài khoản điều phối :: `409 ASSIGNEE_WAREHOUSE_MISMATCH “Nhân viên nhận task phải đang hoạt động và thuộc đúng kho.”`
- ĐẠT: nhân viên kho không tự phân công được :: `403 FORBIDDEN “Thao tác này chỉ dành cho điều phối viên.”`
- ĐẠT: phân công đúng nhân viên đang hoạt động, cùng kho :: `200`

## AC-18.2 — Đạt

- ĐẠT: chuyển giao thiếu lý do bị từ chối :: `400 VALIDATION_FAILED “Thao tác này cần lý do.”`
- ĐẠT: không chuyển cho người kho khác :: `409 ASSIGNEE_WAREHOUSE_MISMATCH “Nhân viên nhận task phải đang hoạt động và thuộc đúng kho.”`
- ĐẠT: không dùng assign để giao lại nhiệm vụ đã có người :: `409 TASK_STATE_CONFLICT “Trạng thái task không cho phép thao tác này.”`
- ĐẠT: chuyển giao: giữ nguyên trạng thái và lượng giữ :: `{"http":"200","t":{"status":"IN_PROGRESS","assignee_id":"e31a6584-8f1a-4f2c-a874-536e68a37202","reason":null}}`
- ĐẠT: AuditLog ghi người cũ, người mới, người thao tác, lý do :: `{"log":{"action":"WAREHOUSE_TASK_TRANSFERRED","before_state":{"task_id":"ebb128a7-e3c1-40ea-a98c-c0a862a64e4e","assignee_id":"fef30be9-60b9-42eb-b8f8-401d9a748eb4","task_status":"IN_PROGRESS"},"after_state":{"task_id":"ebb128a7-e3c1-40ea-a98c-c0a862a64e4e","assignee_id":"e31a6584-8f1a-4f2c-a874-536e`
- ĐẠT: không chuyển giao nhiệm vụ đã kết thúc :: `409 TASK_STATE_CONFLICT “Trạng thái task không cho phép thao tác này.”`

## AC-18.3 — Đạt

- ĐẠT: nhân viên kho không tự mở lại :: `403 FORBIDDEN “Thao tác này chỉ dành cho điều phối viên.”`
- ĐẠT: mở lại thiếu lý do bị từ chối :: `400 VALIDATION_FAILED “Thao tác này cần lý do.”`
- ĐẠT: chưa xử lý thì nhiệm vụ giữ BLOCKED, không làm tiếp được :: `409 TASK_STATE_CONFLICT “Trạng thái task không cho phép thao tác này.” / 409 TASK_STATE_CONFLICT “Trạng thái task không cho phép thao tác này.”`
- ĐẠT: điều phối mở lại kèm lý do :: `{"http":"200","t":{"status":"ASSIGNED","assignee_id":"61f3c604-71d0-4111-bcba-717739ed4e3c","reason":"UR02 đã đủ hàng"}}`

## AC-19.1 — Đạt

- ĐẠT: chỉ người được giao thấy nhiệm vụ (đồng nghiệp cùng kho và kho khác không thấy) :: `{"me":true,"mate":false,"far":false}`
- ĐẠT: không nhảy ASSIGNED → READY :: `409 TASK_STATE_CONFLICT “Trạng thái task không cho phép thao tác này.”`
- ĐẠT: người khác không bắt đầu được :: `["404 TASK_NOT_FOUND “Không tìm thấy công việc trong phạm vi của bạn.”","404 TASK_NOT_FOUND “Không tìm thấy công việc trong phạm vi của bạn.”","403 FORBIDDEN “Thao tác này chỉ dành cho nhân viên kho được giao.”"]`
- ĐẠT: đúng người đi ASSIGNED → IN_PROGRESS → READY :: `200 / 200`

## AC-19.2 — Đạt

- ĐẠT: báo sai lệch thiếu lý do bị từ chối :: `400 VALIDATION_FAILED “Thao tác này cần lý do.”`
- ĐẠT: báo sai lệch kèm lý do → BLOCKED :: `{"http":"200","t":{"status":"BLOCKED","assignee_id":"2bafb91b-a27a-4bd2-836c-871c916ddcfb","reason":"UR02 chỉ đếm được 3/4"}}`
- ĐẠT: đang BLOCKED thì không xác nhận READY được :: `409 TASK_STATE_CONFLICT “Trạng thái task không cho phép thao tác này.”`

## AC-19.3 — Đạt

- ĐẠT: start, report, resume, ready không đổi tồn, lượng giữ, lô vẫn HELD :: `[["start",{"q":10,"r":3},"HELD"],["report",{"q":10,"r":3},"HELD"],["resume",{"q":10,"r":3},"HELD"],["start",{"q":10,"r":3},"HELD"],["ready",{"q":10,"r":3},"HELD"]]`
- ĐẠT: có vận đơn nhưng chưa bàn giao thì nhiệm vụ chưa hoàn tất
- ĐẠT: chỉ khi bàn giao thành công nhiệm vụ mới hoàn tất và trừ tồn :: `{"t":{"status":"ISSUED","assignee_id":"fefa374c-d649-4e61-ad6a-23f4fe1b3dd8","reason":"UR02"},"s":{"q":7,"r":0}}`

## AC-20.1 — Không đạt

- ĐẠT: lập được khi nhiệm vụ chưa READY, mã duy nhất, không đổi tồn :: `["201","201"]`
- ĐẠT: lô đã hủy thì không lập được :: `409 ALLOCATION_NOT_AVAILABLE_FOR_SHIPMENT “Lô không còn hợp lệ để lập vận đơn.”`
- **KHÔNG ĐẠT**: lô hợp lệ của đơn đã quá hạn giao vẫn lập được vận đơn :: `hạn tương lai: 409 INVALID_HANDOVER_DEADLINE “Hạn bàn giao phải trước hạn giao đủ của đơn hàng.” | hạn đã qua: 409 HANDOVER_BUSINESS_DATE_PASSED “Hạn bàn giao phải ở tương lai.”`

## AC-20.2 — Đạt

- ĐẠT: tạo trùng cho cùng lô bị từ chối :: `409 SHIPMENT_ALREADY_EXISTS “Lô đã có vận đơn.”`
- ĐẠT: 5 vòng tạo 3 vận đơn song song: mỗi lô chỉ 1 :: `{"good":5,"notes":[]}`
- ĐẠT: đối tác đã ngừng bị từ chối :: `409 CARRIER_INACTIVE “Carrier đã ngừng hoạt động.”`

## AC-20.3 — Đạt

- ĐẠT: đổi sang đối tác đang hoạt động :: `200`
- ĐẠT: không đổi sang đối tác đã ngừng :: `409 CARRIER_INACTIVE “Carrier đã ngừng hoạt động.”`
- ĐẠT: sửa ghi chú, hạn bàn giao :: `200`
- ĐẠT: hủy vận đơn nháp; tạo, sửa, hủy không đổi tồn và lượng giữ :: `{"http":"200","before":{"q":500,"r":15},"now":{"q":500,"r":15}}`
- ĐẠT: có AuditLog cho tạo, sửa, hủy :: `["CARRIER_SHIPMENT_CREATED","CARRIER_SHIPMENT_UPDATED","CARRIER_SHIPMENT_UPDATED","CARRIER_SHIPMENT_CANCELLED"]`
- ĐẠT: sau khi hủy lập lại được vận đơn cho lô đó :: `201`

## AC-20.4 — Đạt

- ĐẠT: vận đơn đã bàn giao không sửa, không hủy được :: `["409 SHIPMENT_STATE_CONFLICT “Trạng thái vận đơn không cho phép thao tác này.”","409 SHIPMENT_STATE_CONFLICT “Trạng thái vận đơn không cho phép thao tác này.”"]`

## AC-21.1 — Đạt

- ĐẠT: nhiệm vụ chưa phân công/chưa READY thì chặn :: `409 WAREHOUSE_TASK_NOT_READY “Công việc kho chưa sẵn sàng bàn giao.”`
- ĐẠT: đang soạn (IN_PROGRESS) thì chặn :: `409 WAREHOUSE_TASK_NOT_READY “Công việc kho chưa sẵn sàng bàn giao.”`
- ĐẠT: đối tác đã ngừng thì chặn :: `409 CARRIER_INACTIVE “Carrier đã ngừng hoạt động.”`
- ĐẠT: vận đơn đã hủy thì chặn :: `409 SHIPMENT_STATE_CONFLICT “Trạng thái vận đơn không cho phép thao tác này.”`

## AC-21.2 — Đạt

- ĐẠT: đối tác từ chối, hàng đủ: không bàn giao, không trừ/nhả tồn, giữ READY :: `{"http":"200","t":"READY"}`
- ĐẠT: kiểm đếm thiếu lúc bàn giao: không sang HANDED_OVER, không trừ tồn :: `409 HANDOVER_QUANTITY_MISMATCH “Carrier phải nhận đúng toàn bộ lô.”`
- ĐẠT: báo sai lệch khi bàn giao: nhiệm vụ về BLOCKED, giữ nguyên tồn :: `{"http":"200","t":"BLOCKED"}`
- ĐẠT: xử lý xong thì bàn giao lại được :: `200`

## AC-21.3 — Đạt

- ĐẠT: kho và sản phẩm ngừng sau phân bổ vẫn bàn giao được :: `{"http":"200","al":"ISSUED"}`
- ĐẠT: giảm cùng lúc quantity và reserved, đúng một DEDUCT, có AuditLog :: `{"s":{"q":6,"r":0},"m":[{"t":"DEDUCT","q":-4,"r":-4,"w":"627ee5c1-0931-4844-af77-fa2eb3c5893e"}],"au":["CARRIER_SHIPMENT_CREATED","CARRIER_SHIPMENT_HANDED_OVER","WAREHOUSE_TASK_ASSIGN","WAREHOUSE_TASK_START","WAREHOUSE_TASK_READY"]}`

## AC-21.4 — Đạt

- ĐẠT: 5 vòng 4 lệnh bàn giao song song: đúng một DEDUCT :: `{"good":5,"notes":[]}`
- ĐẠT: 12 vòng bàn giao tranh với hủy đơn: chỉ một bên thắng, tồn khớp :: `{"ok":12,"won":{"handover":4,"rival":8},"lose":["409 CONCURRENT_UPDATE “Dữ liệu đã thay đổi. Vui lòng tải lại.”","409 FULFILLMENT_ALREADY_ISSUED “Không thể hủy đơn vì một phần hàng đã xuất kho.”"],"notes":[]}`
- ĐẠT: 12 vòng bàn giao tranh với phân bổ lại: chỉ một bên thắng, tồn khớp :: `{"ok":12,"won":{"handover":4,"rival":8},"lose":["409 CONCURRENT_UPDATE “Dữ liệu đã thay đổi. Vui lòng tải lại.”","409 ORDER_ALREADY_HANDED_OVER “Đơn đã có hàng xuất kho hoặc bàn giao.”"],"notes":[]}`
- ĐẠT: ép lỗi khi ghi audit_logs giữa giao dịch: rollback hết :: `{"http":500,"ship":"DRAFT","st":{"q":10,"r":5}}`
- ĐẠT: ép lỗi khi ghi inventory_movements giữa giao dịch: rollback hết :: `{"http":500,"ship":"DRAFT","st":{"q":10,"r":5}}`

## AC-22.1 — Đạt

- ĐẠT: ghi kết quả một phần (3/5) dù đối tác đã ngừng sau bàn giao :: `{"http":"201","outcome":"PARTIAL"}`
- ĐẠT: ghi kết quả đủ (5/5) dù đối tác đã ngừng sau bàn giao :: `{"http":"201","outcome":"DELIVERED"}`
- ĐẠT: ghi kết quả không giao được (0/5) dù đối tác đã ngừng sau bàn giao :: `{"http":"201","outcome":"FAILED"}`
- ĐẠT: quản trị không ghi được kết quả :: `403 FORBIDDEN “Bạn không có quyền thực hiện yêu cầu này.”`
- ĐẠT: nhân viên kho không ghi được kết quả :: `403 FORBIDDEN “Bạn không có quyền thực hiện yêu cầu này.”`

## AC-22.2 — Đạt

- ĐẠT: 3 dòng mỗi dòng 1, giao 1 bỏ 2: PARTIAL :: `{"http":"201","outcome":"PARTIAL","lines":["FULL","FAILED","FAILED"]}`

## AC-22.3 — Đạt

- ĐẠT: vận đơn chưa bàn giao bị từ chối :: `409 SHIPMENT_NOT_HANDED_OVER “Vận đơn chưa được bàn giao.”`
- ĐẠT: vượt lượng bàn giao bị từ chối :: `409 DELIVERY_TOTAL_INCONSISTENT “Số giao không khớp lượng bàn giao.”`
- ĐẠT: số âm bị từ chối :: `400 VALIDATION_ERROR “lines[0].delivered_quantity không hợp lệ.”`
- ĐẠT: kết quả cuối lần hai bị từ chối :: `409 DELIVERY_RESULT_EXISTS “Vận đơn đã có kết quả cuối cùng.”`
- ĐẠT: 4 vòng 3 lệnh ghi kết quả song song: chỉ một kết quả :: `{"good":4,"notes":[]}`

## AC-22.4 — Đạt

- ĐẠT: PARTIAL: không tự cộng tồn, không tự tạo phiếu nhận hoàn :: `{"before":{"q":5,"r":0},"now":{"q":5,"r":0}}`
- ĐẠT: FAILED: không tự cộng tồn, không tự tạo phiếu nhận hoàn :: `{"before":{"q":5,"r":0},"now":{"q":5,"r":0}}`

## AC-23.1 — Đạt

- ĐẠT: nhân viên kho gốc tra cứu được hàng cần nhận :: `200`
- ĐẠT: hàng hỏng thiếu lý do bị từ chối :: `400 VALIDATION_ERROR “lines[0].damage_reason không hợp lệ.”`
- ĐẠT: nhận hai đợt, phân loại tốt/hỏng, kho, sản phẩm, đối tác đều đã ngừng :: `["201","201"]`

## AC-23.2 — Đạt

- ĐẠT: chỉ hàng tốt (3) cộng vào tồn và ghi RETURN; hàng hỏng (1) không cộng :: `{"before":{"q":4,"r":0},"after":{"q":7,"r":0},"m":[{"t":"RETURN","q":3,"r":0,"w":"7a69bf6a-0eb4-4e77-88c5-52a1fa08c7d2"}]}`
- ĐẠT: lượng giữ và số khách đã nhận giữ nguyên :: `{"before":{"q":4,"r":0},"after":{"q":7,"r":0}}`

## AC-23.3 — Đạt

- ĐẠT: nhân viên kho khác bị từ chối :: `403 RETURN_WAREHOUSE_MISMATCH “Chỉ kho gốc được xác nhận hàng hoàn.”`
- ĐẠT: đường API cũ /control/returns cũng từ chối kho khác :: `404 HTTP_ERROR “Yêu cầu không thể được xử lý.”`
- ĐẠT: vượt số còn ngoài kho (4 > 3) bị từ chối :: `409 RETURN_EXCEEDS_OUTSTANDING “Số thực nhận vượt lượng còn ngoài kho.”`
- ĐẠT: gửi lại cùng Idempotency-Key không cộng hai lần :: `["201","201"]`
- ĐẠT: 4 vòng 3 phiếu song song cho cùng hàng: chỉ cộng một lần :: `{"good":4,"notes":[]}`
- ĐẠT: đơn đã DELIVERED vẫn nhận hoàn được hàng của lô cũ (dữ liệu dựng) :: `{"http":"201"}`

## AC-24.1 — Đạt

- ĐẠT: thiếu / đang xử lý / còn được bù đúng ở mọi mốc, mỗi lô tính một lần :: `[["sau kết quả 7/10",[3,0,3]],["lô bù đang giữ",[3,2,1]],["lô bù READY",[3,2,1]],["có vận đơn",[3,2,1]],["đang giao",[3,2,1]],["lô bù giao 1/2",[2,0,2]]]`

## AC-24.2 — Đạt một phần

- ĐẠT: chưa nhận đủ hàng hoàn thì chưa cho bù :: `409 SUPPLEMENT_ORIGIN_RECONCILIATION_PENDING “Cần có kết quả giao và nhận đủ hàng hoàn tại kho gốc trước khi giao bù.”`
- ĐẠT: kho khác kho gốc bị từ chối :: `409 SUPPLEMENT_WAREHOUSE_MISMATCH “Kho giao bổ sung phải là kho gốc của phần giao thiếu đã đối soát.”`
- ĐẠT: kho gốc không đủ tồn khả dụng bị từ chối :: `409 INSUFFICIENT_AVAILABLE_STOCK “Kho không đủ tồn khả dụng cho toàn bộ lô.”`
- ĐẠT: đủ điều kiện: giữ hàng tại kho gốc, có lô và nhiệm vụ :: `201`
- ĐẠT: lô bù đi hết soạn → vận đơn → bàn giao → kết quả, đơn thành DELIVERED :: `{"outcome":"DELIVERED","s":{"q":7,"r":0}}`
- **KHÔNG ĐẠT**: đơn đã quá hạn giao: lô bù vẫn đi tiếp được tới vận đơn :: `giữ hàng bù: 201 | lập vận đơn: 409 INVALID_HANDOVER_DEADLINE “Hạn bàn giao phải trước hạn giao đủ của đơn hàng.” | đang giữ 2`

## AC-24.3 — Đạt

- ĐẠT: không tự tạo lô bù sau kết quả thiếu
- ĐẠT: vượt phần còn thiếu (4 > 3) bị từ chối :: `409 SUPPLEMENT_EXCEEDS_MISSING “Lượng giao bổ sung vượt phần còn thiếu.”`
- ĐẠT: 4 vòng 3 lệnh bù song song: tổng giao + đang xử lý không vượt số đặt :: `{"good":4,"notes":[]}`
- ĐẠT: đơn đã đóng thì không bù được :: `409 SUPPLEMENT_BLOCKED “Đơn không còn được giao bổ sung.”`

## AC-25.1 — Đạt

- ĐẠT: chưa có kết quả giao thì không đóng :: `409 CLOSE_SHORT_BLOCKED “Cần có kết quả giao thiếu và hoàn tất các công việc đang xử lý.”`
- ĐẠT: còn hàng ngoài kho mà không khai mất thì không đóng :: `409 CLOSE_SHORT_BLOCKED “Số lượng mất phải khớp từng dòng chưa thu hồi. Nếu còn hàng đang về, hãy chờ kho nhận.”`
- ĐẠT: khai mất sai số lượng (2 thay vì 3) bị từ chối :: `409 CLOSE_SHORT_BLOCKED “Số lượng mất phải khớp từng dòng chưa thu hồi. Nếu còn hàng đang về, hãy chờ kho nhận.”`
- ĐẠT: khai mất vượt số lượng (4) bị từ chối :: `409 CLOSE_SHORT_BLOCKED “Số lượng mất phải khớp từng dòng chưa thu hồi. Nếu còn hàng đang về, hãy chờ kho nhận.”`
- ĐẠT: khai mất thiếu lý do bị từ chối :: `400 VALIDATION_ERROR “Lý do mất hàng không hợp lệ.”`
- ĐẠT: khai mất thiếu chứng cứ bị từ chối :: `400 VALIDATION_ERROR “Mã hoặc liên kết chứng cứ không hợp lệ.”`
- ĐẠT: không nêu lý do đóng bị từ chối :: `400 VALIDATION_ERROR “Lý do đóng đơn không hợp lệ.”`
- ĐẠT: còn lô bù đang xử lý thì không đóng :: `409 CLOSE_SHORT_BLOCKED “Cần có kết quả giao thiếu và hoàn tất các công việc đang xử lý.”`
- ĐẠT: đơn đã giao đủ thì không đóng thiếu :: `409 CLOSE_SHORT_BLOCKED “Đơn đã kết thúc hoặc đã giao đủ.”`
- ĐẠT: khai mất đúng lô, đúng 3, có lý do và chứng cứ: đóng được, hàng mất không vào kho :: `{"http":"201","before":{"q":25,"r":0},"now":{"q":25,"r":0}}`

## AC-25.2 — Đạt

- ĐẠT: trạng thái CLOSED_SHORT (khác CANCELLED, DELIVERED) :: `{"outcome":"CLOSED_SHORT","status":"CONFIRMED"}`
- ĐẠT: AuditLog lưu số thiếu, lý do, chứng cứ :: `{"action":"ORDER_CLOSED_SHORT","reason":"UR02 khách dừng nhận","before_state":null,"after_state":{"short":[{"quantity":3,"order_item_id":"137d7093-3337-4297-8dd1-46fe9fa40e10"}],"losses":[{"reason":"UR02 thất lạc","evidence":"UR02-CC-252","quantity":2,"allocation_item_id":"912cdc9f-e663-4f75-a950-6d`
- ĐẠT: số đã giao và tồn kho không đổi
- ĐẠT: chặn giao bù sau khi đóng :: `409 SUPPLEMENT_BLOCKED “Đơn không còn được giao bổ sung.”`

## AC-25.3 — Đạt

- ĐẠT: khách nhận đủ: DELIVERED, khác đóng thiếu :: `DELIVERED`
- ĐẠT: đơn đã DELIVERED vẫn nhận hoàn được hàng của lô cũ (dữ liệu dựng) :: `{"http":"201"}`
