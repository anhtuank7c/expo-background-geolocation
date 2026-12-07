# Tuân thủ nền tảng

> 🌐 [English](platform-compliance.md) · **Tiếng Việt** — bản tiếng Anh là bản chính; bản này là bản dịch thứ cấp.

Những gì các nền tảng và các store yêu cầu, và trong số đó phần nào là việc của thư viện so với
phần nào là việc của host app. Đã kiểm chứng với tài liệu nền tảng vào tháng 12 năm 2026; hãy kiểm tra
lại trước mỗi lần phát hành, vì đây là phần thay đổi nhanh nhất của dự án.

---

## Android

### Yêu cầu về quyền và service

Android gắn bốn yêu cầu vào một location foreground service: một service type được khai báo, quyền cho
type đó, một notification hiển thị, và một form review trong Play Console — cộng thêm một form thứ hai
khi app còn yêu cầu `ACCESS_BACKGROUND_LOCATION`.

| Yêu cầu | Nằm ở đâu |
|---|---|
| `android:foregroundServiceType="location"` | manifest của thư viện + được plugin đưa ra |
| `FOREGROUND_SERVICE` + `FOREGROUND_SERVICE_LOCATION` | config plugin. Cái theo type là bắt buộc từ API 34 |
| Notification thường trực | `TrackingService.buildNotification` |
| `ACCESS_FINE_LOCATION` / `ACCESS_COARSE_LOCATION` | config plugin |
| `ACCESS_BACKGROUND_LOCATION` | config plugin, **có thể opt-out** |
| `ACTIVITY_RECOGNITION` (API 29+) | config plugin, có thể opt-out |
| `POST_NOTIFICATIONS` (API 33+) | config plugin |

### Ràng buộc định hình kiến trúc

Các app target Android 12 (API 31) trở lên không thể khởi động một foreground service khi đang ở
background, với vài ngoại lệ hẹp. Cụ thể hơn cho thư viện này: **một foreground service loại `location`
không thể được tạo khi app đang ở background trừ khi `ACCESS_BACKGROUND_LOCATION` đã được cấp.**

Hệ quả:

- đường wake stationary→moving về mặt cấu trúc phụ thuộc vào quyền background location
- `BootReceiver` chạy trong background, nên `startOnBoot` chỉ hoạt động trọn vẹn khi có quyền đó;
  không có nó, ta chỉ khôi phục được region monitoring cho geofence
- do đó foreground service duy trì suốt cả phiên (xem `architecture.md`)

### Dòng thời gian phiên bản đáng theo dõi

| Phiên bản | Thay đổi ảnh hưởng đến thư viện này |
|---|---|
| 10 (29) | Giới thiệu `ACCESS_BACKGROUND_LOCATION`; phải là một prompt thứ hai riêng biệt |
| 10 (29) | `ACTIVITY_RECOGNITION` trở thành quyền runtime |
| 12 (31) | Foreground service không thể được khởi động từ background |
| 13 (33) | Quyền runtime `POST_NOTIFICATIONS`; người dùng có thể dừng app từ Active apps |
| 14 (34) | Các quyền foreground-service theo type trở thành bắt buộc |
| 15 (35) | `dataSync`/`mediaProcessing` bị giới hạn thời gian background; `dataSync` không thể khởi chạy từ `BOOT_COMPLETED`. `location` không có timeout tự động |
| 16 | Hạn ngạch runtime cho các job background khởi động từ một foreground service — ảnh hưởng `SyncWorker`, không ảnh hưởng location service |
| 17 (từ 2027-01-27) | Các app target 17+ dùng nút location của Android cho một lần lấy vị trí chính xác; khai báo bằng `onlyForLocationButton` |

### Review của Google Play — việc của host app, mà thư viện phải tạo điều kiện

Play kiểm tra ba thứ đối với background location:

1. form khai báo ở **Play Console → App content → Sensitive app permissions →
   Location permissions**
2. một **prominent in-app disclosure (thông báo nổi bật trong app) trước prompt xin quyền runtime**
3. một chính sách bảo mật hợp lệ, được nhập trong Play Console và liên kết bên trong app, có đề cập
   location

Các quy tắc về disclosure gây ra phần lớn các trường hợp bị từ chối:

- nó phải xuất hiện **trước** prompt xin quyền location runtime
- nó phải xuất hiện trong **quá trình sử dụng bình thường**, không phải ẩn sau một menu settings
- nó phải chứa từ **"location"**
- nó phải cho biết việc dùng background bằng một trong: **"background"**, **"when the app is
  closed"**, **"always in use"**, **"when the app is not in use"**
- một **video minh họa 30 giây trở xuống**: disclosure → prompt hệ thống → tính năng
  hoạt động trong background

Và quy tắc quyết định kết quả: **Play từ chối background location cho những tính năng có thể hoạt động
ở foreground, hoặc nơi mà một foreground service là đủ.** Việc được duyệt phụ thuộc vào chuyện truy cập
background thật sự cần thiết cho chức năng cốt lõi của app.

#### Điều này nghĩa là gì với API của thư viện

Hai yêu cầu cứng:

- **`requestPermission()` phải hỗ trợ một bước disclosure trước prompt.** ✅ Đã làm qua
  `backgroundPermissionRationale` (Android): khi có `message`, `requestPermission()` hiển thị một dialog
  disclosure nổi bật **trước** khi chuyển sang prompt background-location — nút positive tiếp tục, negative
  resolve mà không có quyền background. `{applicationName}` / `{backgroundPermissionOptionLabel}` được thay,
  và một cảnh báo được ghi nếu message không đạt quy tắc chữ của Play (chứa "location" + một cụm từ
  background; thực thi bởi helper thuần, có unit test `Disclosure`). Bản thân phần ghép dialog chưa verify
  trên thiết bị. App chủ vẫn chịu trách nhiệm cấu hình một message tuân thủ và lo phần khai báo ở Play
  Console + privacy policy — thư viện chỉ làm cho bước disclosure bắt buộc trở nên khả thi.
- **Việc không khai báo `ACCESS_BACKGROUND_LOCATION` phải là một đường chính được ghi rõ trong tài liệu.**
  `enableBackgroundLocation: false` có trong config plugin, nhưng hiện được trình bày như một lựa chọn
  opt-out. Nó nên được trình bày như default đúng đắn cho bất kỳ app nào mà việc tracking bắt đầu từ một
  hành động của người dùng ở foreground — tức phần lớn các app — bởi vì xin một quyền bạn không cần tự nó
  đã là lý do để bị từ chối.

Cũng lưu ý: vì những quyền mà một dependency khai báo không thể bị gỡ bằng cách bỏ qua, plugin phát ra
các quyền đã opt-out kèm `tools:node="remove"`.

---

## iOS

### Info.plist và capabilities

| Key | Cần cho |
|---|---|
| `UIBackgroundModes: ["location"]` | background location nói chung. Không có nó, đặt `allowsBackgroundLocationUpdates` sẽ raise lúc runtime |
| `NSLocationWhenInUseUsageDescription` | mọi truy cập location |
| `NSLocationAlwaysAndWhenInUseUsageDescription` | prompt Always. Không có nó, iOS âm thầm từ chối hiển thị và authorization không bao giờ nâng cấp |
| `NSMotionUsageDescription` | `CMMotionActivityManager` |
| `NSLocationTemporaryUsageDescriptionDictionary` | `requestTemporaryFullAccuracy`, một sub-key cho mỗi purpose key |
| `UIBackgroundModes: ["fetch"]` | `BGAppRefreshTask` — **opt-in** |
| `UIBackgroundModes: ["processing"]` | `BGProcessingTask` / `BGContinuedProcessingTask` — **opt-in** |
| `BGTaskSchedulerPermittedIdentifiers` | mọi task identifier. Thiếu → `submit(_:)` ném `notPermitted` |
| `NSLocationRequireExplicitServiceSession` | tùy chọn; opt-in việc dùng `CLServiceSession` tường minh |

### Authorization và relaunch

Chỉ có authorization `Always` mới cho phép iOS khởi chạy một app đã bị terminate, và chỉ cho các dịch vụ
significant-change, visits và region-monitoring. Với `WhenInUse`, một app đã bị terminate phải được người
dùng mở lại trước khi các cập nhật background tiếp tục.

Hai điểm cần lưu ý để ghi cho người dùng thay vì tìm cách né:

- khi Background App Refresh bị tắt cho app, các sự kiện significant-change và region-monitoring không
  được giao
- **trên iOS 26 có những báo cáo đáng tin từ giới developer rằng việc relaunch một app đã bị terminate
  không còn xảy ra nữa**, cho cả significant-change lẫn region monitoring. Hãy kiểm chứng trên một thiết bị
  iOS 26 thật trước khi hứa bất cứ điều gì về hành vi force-quit. Phạm vi đặt ra của thư viện này là "hoạt
  động khi backgrounded hoặc suspended", không phải "sống sót qua force-quit".

Con đường duy nhất còn lại để giao vị trí sau force-quit là một `CLLocationPushServiceExtension`: một tiến
trình extension riêng được đánh thức bởi một location push qua APNs. Nó cần entitlement
`com.apple.developer.location.push` trên cả app lẫn extension, một App Group dùng chung, authorization
`Always`, và hạ tầng server để gửi các push — đây là mô hình pull, nên không có server nghĩa là không có
vị trí. Developer cũng báo rằng tùy chọn yêu cầu entitlement không còn hiển thị trong Apple Developer
Portal. **Ngoài phạm vi.**

### Background mode không miễn phí — đo lại sau mỗi thay đổi

Có những báo cáo đáng tin rằng việc giao của `CLServiceSession(authorization: .always)` trở nên không đáng
tin trên iOS 18 sau khi một app thêm các `BGProcessingTask`, trong khi các significant location change thì
không bị ảnh hưởng.

Chính sách cho thư viện này:

1. `location` là background mode duy nhất được bật mặc định
2. `fetch` và `processing` là các prop config-plugin **opt-in**, mặc định tắt
3. sau bất kỳ thay đổi nào với tập background mode, hãy đo lại việc giao vị trí qua một lần chạy nhiều giờ
   trên thiết bị thật trước khi ship
4. ghi rõ rằng các background task của chính host app cũng rút từ cùng ngân sách đó

### Ánh xạ BGTaskScheduler

| Loại task | Mode cần | Dùng ở đây |
|---|---|---|
| `BGAppRefreshTask` | `fetch` | Đẩy queue upload (~30s); cơ chế đánh thức cho `schedule` trên iOS |
| `BGProcessingTask` | `processing` | Prune DB, rút một backlog lớn; chạy khi rảnh hoặc đang sạc |
| `BGContinuedProcessingTask` (iOS 26+) | `processing` | Công việc mà người dùng chủ động bắt đầu ở foreground và tiếp tục ở background — ví dụ "start trip". Không dùng cho bảo trì định kỳ hay sync âm thầm |

### App Review

Các purpose string là thứ mà một reviewer đọc, và chúng phải biện minh cụ thể cho việc dùng *background*.
Biện minh mơ hồ là nguyên nhân từ chối thường gặp. Các default của config plugin cố ý là các placeholder
chung chung — app phải thay bằng văn bản mô tả đúng những gì chúng thực sự làm.

---

## Checklist phát hành

Trước bất kỳ lần phát hành nào động đến quyền, service hay background mode:

- [ ] `npm run typecheck` sạch
- [ ] Android build được và một thiết bị thật hoàn thành chuỗi thao tác on-device trong README gốc
- [ ] iOS build được và một thiết bị thật hoàn thành đúng chuỗi đó
- [ ] Hành vi force-quit trên iOS 26 đã được kiểm chứng lại; README được cập nhật nếu nó thay đổi
- [ ] Tập background mode không đổi, hoặc việc giao vị trí đã được đo lại qua vài giờ
- [ ] `docs/parity.md` đã cập nhật cho mọi config option mới
- [ ] `types.ts`, `Config.kt`, `Config.swift` thống nhất với nhau trên mọi option
- [ ] cả hai file `MotionStateMachine` vẫn phản chiếu lẫn nhau
- [ ] Bảng build-status trong README vẫn còn đúng sự thật
