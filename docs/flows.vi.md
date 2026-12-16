# Các luồng vận hành

> [English](flows.md) và **Tiếng Việt**. Bản tiếng Anh là bản chính; bản này là bản dịch thứ cấp.

Phần diễn giải đi kèm cho `diagrams/expo-background-geolocation.drawio`. Mỗi mục nêu tên
trang sơ đồ minh họa cho nó.

---

## 1. Cold start khi tracking đã được bật trước đó

> Trang: **Layer architecture**, **Android process lifecycle**, **iOS tiered strategy**

Thuộc tính quan trọng: tracking tiếp tục chạy mà không cần đợi JavaScript.

**Android.** Process có thể được tạo bởi launcher, bởi `TransitionReceiver`, bởi
`BootReceiver`, hoặc do hệ thống tái tạo `TrackingService` sau khi bị kill. Dù là trường hợp
nào, entry point đó đều gọi `TrackingController.requireInit(context)` trước tiên. Init nạp
config từ SharedPreferences, mở SQLite, gọi `store.releaseAll()` để thu hồi bất kỳ batch nào
mà một lần crash đã để lại ở trạng thái khóa, rồi khôi phục `motionState` và `odometer`. Chỉ
sau đó entry point mới thực hiện phần việc riêng của mình.

**iOS.** `BackgroundGeolocationAppDelegate` chạy trong
`didFinishLaunchingWithOptions`. Nếu `launchOptions[.location]` có mặt thì app đã được khởi
chạy *vì* một sự kiện location, nên controller được khởi tạo ngay lập tức;
`resumeAfterRelaunch()` sau đó khởi động lại cơ chế khớp với state đã khôi phục:
`liveUpdates`/`startUpdatingLocation` cho `moving`, significant-change monitoring cho
`stationary`. Nếu controller đợi JS bundle, sự kiện gây ra lần khởi chạy có thể đã biến mất.

Khi JS nạp xong, `ready()` được gọi, config được merge, và `OnCreate` gắn
event sink. Mọi thứ đã được ghi trước thời điểm đó thì đã nằm sẵn trong SQLite.

---

## 2. `start()` → fix đầu tiên → trạng thái ổn định

> Trang: **Motion state machine**

1. JS gọi `start()`. Controller đặt `enabled`, kiểm tra quyền foreground, và trên
   Android khởi động `TrackingService` (foreground service + notification).
2. `machine.start()` trả về `MOVING` một cách vô điều kiện. Chưa có fix nào, và một
   stationary geofence không thể được đặt nếu thiếu fix, nên chu kỳ stop-detection đầu tiên
   sẽ ổn định lại trong vòng `stopTimeout`.
3. `StartLocationUpdates` → `LocationEngine` cấu hình độ chính xác, distance filter và
   activity type rồi bắt đầu nhận updates.
4. Mỗi fix đi vào `machine.onLocation(fix)`:
   - **accuracy gate**: loại bỏ nếu `accuracy > locationAccuracyFilter`. Một fix sai số 500m
     còn tệ hơn là không có fix; nó làm hỏng odometer và có thể kích hoạt nhầm stop detection.
   - **odometer**: cộng thêm khoảng cách tính từ fix trước đó, nhưng chỉ khi khoảng cách đó
     vượt quá trung bình độ chính xác của hai fix. Thiếu guard này thì một chiếc điện thoại
     đặt trên bàn cũng dồn lên hàng kilômét.
   - **record**: effect `RecordLocation` → SQLite → sự kiện `location` → có thể sync.
   - **stop detection**: so sánh tốc độ (được báo cáo, hoặc suy ra từ độ dịch chuyển) với
     `stopSpeedThreshold`.
   - **elasticity**: nếu tốc độ thay đổi đáng kể, tái kích hoạt updates với một
     `effectiveDistanceFilter` mới.

---

## 3. Chuyển sang stationary

> Trang: **Motion state machine**

Fix dưới ngưỡng đầu tiên khởi động bộ đếm dừng (stop timer). `stopTimeout` phút di chuyển
dưới ngưỡng liên tục sẽ xác nhận (commit) quá trình chuyển trạng thái; bất kỳ fix nào nhanh
hơn đều reset nó.

Một ticker 30 giây gọi `machine.onTick()` bởi vì trường hợp đáng quan tâm chính là lúc các
fix *ngừng đến*. Một thiết bị đứng yên trong nhà thường không tạo ra thêm update nào nữa, nên
một bộ đếm thuần túy dựa trên fix sẽ không bao giờ kích hoạt.

Khi commit, machine phát ra:

1. `StopLocationUpdates`: phần cứng tắt đi. Đây chính là chỗ tiết kiệm pin.
2. `SetStationaryGeofence(lat, lon, stationaryRadius)`: neo vào fix cuối cùng.
   Trên iOS controller còn khởi động significant-change monitoring như một lớp dự phòng.
3. `EmitMotionChange(false, anchor)` → sự kiện `motionchange`; Android cũng đổi
   nội dung text của notification.

Lưu ý điều **không** xảy ra trên Android: foreground service không bị dừng. Xem
`architecture.md` để biết vì sao đường restart đó là một cái bẫy.

Nếu không có `lastFix`, quá trình chuyển trạng thái bị từ chối và machine vẫn ở `MOVING`: một
stationary geofence không có tâm là điều không tồn tại.

---

## 4. Thức dậy từ stationary

> Trang: **Android process lifecycle**

Hai tín hiệu độc lập, bởi mỗi tín hiệu có một chế độ hỏng mà tín hiệu kia bù đắp cho.

**Geofence exit**: đáng tin cậy nhưng chậm; độ trễ notification của region thường là vài
phút. Trên Android, OS gửi một broadcast đến `TransitionReceiver`, có thể đang tạo
process từ đầu. Trên iOS, delegate nhận `didExitRegion`.

**Activity recognition**: nhanh nhưng thỉnh thoảng sai. Một activity khác `still` trên
mức `minimumActivityConfidence` trong lúc stationary sẽ đánh thức tracking mà không cần đợi fence.

Dù theo cách nào, machine chạy `evaluateExit`, vốn tôn trọng `stopDetectionDelay` (giữ lại
exit trong N phút để triệt tiêu nhiễu ở ranh giới; mặc định 0 = hành động ngay), rồi
chuyển sang `MOVING`: xóa fence, bắt đầu updates, phát `motionchange`.

Trên Android, `onStationaryExit()` cũng gọi `TrackingService.start()`, bởi nếu
process vừa mới được tạo bởi broadcast thì chưa có service nào. Đây là bước
đòi hỏi `ACCESS_BACKGROUND_LOCATION`: thiếu nó thì nền tảng từ chối tạo một
foreground service kiểu `location` từ background, và tracking dừng lại ngay tại đây.

---

## 5. Location → persistence → upload

> Trang: **Sync pipeline**

![Sync pipeline: một fix qua accuracy gate, odometer, SQLite, một batch đã claim, POST, rồi delete hoặc release](../diagrams/exports/sync-pipeline.png)

```
fix ──▶ accuracy gate ──▶ odometer ──▶ state machine
                                           │
                                 RecordLocation effect
                                           │
                        ┌──────────────────┴──────────────────┐
                        ▼                                     ▼
                  SQLite insert                      emit "location" to JS
                  + prune(config)                    (or HeadlessDispatcher)
                        │
                  maybeSync()  ── url set? autoSync? count ≥ threshold? ──┐
                                                                          ▼
                                            Android: WorkManager unique work
                                            iOS:     SyncService + bg task assertion
                                                                          │
                                                    claimBatch(limit) ◀───┘
                                                          │
                                                       POST
                                          ┌───────────────┼───────────────┐
                                     2xx  ▼          drop status ▼        ▼ other
                                   delete(uuids)   delete(uuids)    release(uuids)
                                          │               │          + retry later
                                          └──── loop until queue drains
```

Persistence xảy ra trước khi phát sự kiện, và là vô điều kiện. Nếu không có JS nào đang lắng
nghe thì bản ghi vẫn được đưa vào queue. Đó là điều khiến headless dispatcher (đã hiện thực, chưa
kiểm chứng trên thiết bị) chỉ là một khoảng thiếu về mặt hình thức chứ không phải một bug gây mất dữ liệu.

Giao thức claim/release có nghĩa là một lần crash ở bất kỳ điểm nào cũng không làm mất gì và
không nhân đôi gì. `releaseAll()` khi init phục hồi các dòng mà một lần crash đã để lại ở
trạng thái khóa.

`httpDropStatuses` (mặc định `401, 403, 404, 410, 422`) được coi là vĩnh viễn đối với
payload đó và bản ghi bị xóa: nếu không thì một bản ghi "nhiễm độc" sẽ kẹt cả queue
mãi mãi.

---

## 6. Sự kiện geofence

> Trang: **Geofence paging**

![Geofence paging: giám sát N geofence gần nhất cộng một proximity fence bao quanh, và re-page khi ra khỏi proximity fence](../diagrams/exports/geofence-paging.png)

Geofence của người dùng nằm trong SQLite và được đăng ký lại với OS khi `start()`, khi boot, và
sau khi process restart, bởi vì registry sống sót qua reboot nhưng đăng ký với OS thì có thể không.

Khi có một transition, controller tra cứu geofence trong SQLite (callback của OS chỉ mang theo
một định danh), gắn kèm một location (Android lấy được từ sự kiện, iOS lấy một fix đơn lẻ,
vì các region callback không mang theo location), lưu một bản ghi gắn nhãn geofence rồi phát
`geofence`.

**Khoảng thiếu về paging.** Android giám sát tối đa 100 region và iOS 20, trong đó một
slot được dành riêng cho stationary fence. Các app có thể muốn tới hàng nghìn fence. Thiết kế
dự kiến, được đánh dấu `TODO(paging)` trong cả hai `GeofenceEngine`:

1. giữ mọi geofence trong SQLite
2. giám sát N fence gần nhất so với vị trí hiện tại
3. thêm một *proximity* fence lớn bao quanh tập đó
4. khi ra khỏi proximity fence, tính lại N fence gần nhất, đăng ký lại, và phát
   `geofenceschange` kèm phần tách `on`/`off`

Cho tới khi điều đó tồn tại, các geofence vượt quá cap là không hoạt động: iOS ghi một
cảnh báo, Android âm thầm cắt bớt.

---

## 7. Yêu cầu quyền (permission request)

> Trang: **Permission flow**

![Luồng quyền: hai lần prompt của Android theo đúng thứ tự, và lời gọi đơn được resolve ngay của iOS](../diagrams/exports/permission-flow.png)

**Android** là hai lần prompt và phải theo đúng thứ tự này:

1. **prominent disclosure** trong app: bắt buộc bởi Google Play *trước* khi prompt runtime,
   trong quá trình sử dụng thông thường chứ không nằm sau một menu settings
2. `ACCESS_FINE_LOCATION` / `ACCESS_COARSE_LOCATION`
3. chỉ khi đã được cấp, và chỉ trên API 29+: `ACCESS_BACKGROUND_LOCATION` như một prompt
   **riêng biệt**. Yêu cầu cả hai cùng một lúc sẽ khiến quyền background bị âm thầm bỏ qua.
4. resolve với kết quả tổng hợp: `Always` nếu background được cấp, `WhenInUse` nếu chỉ
   foreground, `Denied` nếu không có gì

**iOS** resolve với authorization hiện tại ngay lập tức thay vì đợi
delegate, bởi iOS không prompt lại một khi đã được trả lời và việc đợi sẽ gây deadlock. Các app
quan sát quá trình chuyển trạng thái thực tế thông qua `providerchange`. Prompt nâng cấp từ
WhenInUse→Always chỉ có thể hiển thị một lần duy nhất cho mỗi lần cài đặt, nên
`requestAuthorization(always:)` cẩn trọng về thời điểm nó leo thang.

---

## 8. `stop()` và kết thúc (termination)

`stop()` xóa `enabled`, dừng updates và activity monitoring, xóa stationary
fence, gỡ geofence của người dùng khỏi OS monitoring, hủy ticker, dừng foreground
service và lưu lại state cuối cùng.

**Android task removal**: `onTaskRemoved` kích hoạt khi người dùng vuốt app đi.
`stopOnTerminate` quyết định tracking có dừng hay không. Queue không bị động đến trong cả hai
trường hợp, nên mọi thứ chưa sync sẽ được upload trong phiên tiếp theo.

**iOS termination**: force-quit kết thúc tracking. Việc Core Location khởi chạy lại cho
significant-change, visits và region monitoring là con đường tự động duy nhất quay trở lại, nó
đòi hỏi `Always`, và trên iOS 26 có những báo cáo đáng tin cậy rằng điều đó không còn xảy ra
nữa. Xem `platform-compliance.md`.
