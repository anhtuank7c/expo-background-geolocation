# Kế hoạch & roadmap: expo-background-geolocation

> [English](roadmap.md) và **Tiếng Việt**. Bản tiếng Anh là bản chính; bản này là bản dịch thứ cấp.

## Tổng quan trạng thái

Chú thích: xong, đang làm, chưa bắt đầu. **Cập nhật bảng này trong cùng PR với phần việc**
(xem [Cách làm việc xuyên suốt](#cách-làm-việc-xuyên-suốt)); chi tiết nằm ở từng mục milestone bên dưới.

| Milestone | Trạng thái | Ghi chú |
|---|---|---|
| Phase 0: chuẩn bị | Xong | TS compile; Android build + chạy trên máy thật; iOS build + chạy trên simulator; `example/` chạy; đã có harness unit-test JVM cho `MotionStateMachine` (`:expo-background-geolocation:testDebugUnitTest`) |
| M1: Viết lại iOS theo tier (CoreLocation hiện đại) | Đang làm | Chia thành 4 PR. Xong **1a**: input twin `onPlatformStationary()` + harness unit-test Kotlin (9 test pass). Xong **1b**: seam `LocationDriver`/`RegionMonitor`, controller áp dụng effect qua protocol; `LocationEngine`/`GeofenceEngine` là bản Legacy. Đang làm **2a** (compile trên sim, **CHƯA xác minh trên thiết bị**): `LiveUpdatesDriver` (`CLLocationUpdate.liveUpdates` + `CLBackgroundActivitySession`) + tier iOS-17, machine hạ xuống policy qua `platformManagesMotion` (cờ twin), nối `onPlatformStationary` với pause/resume của nền tảng, `apply()` bỏ qua effect phần cứng ở tier managed. Đang làm **2b** (compile trên sim, **CHƯA xác minh trên thiết bị**): `CLMonitorRegionMonitor`, geofence người dùng chạy trên `CLMonitor` cho iOS 17+ (một monitor có tên sống lâu, đăng ký `events` một lần duy nhất có chống tạo trùng do actor reentrancy, giới hạn 20 vùng nên ghi log `.unmonitored`, tự lọc vào/ra theo từng fence vì `CLMonitor` không có sẵn); sự kiện biên giao qua `RegionMonitorDelegate`. Thêm/xóa geofence được chuyển khỏi façade module vào `TrackingController` (bất biến #1) để luôn đi qua monitor theo tier. Xong **4** docs/diagram: viết lại phần iOS trong `architecture.md` từ "dự kiến" sang đã-hiện-thực-nhưng-CHƯA-xác-minh (seam, conformer theo từng tier, trạng thái trung thực), thêm callout tier iOS trong `parity.md` (ngữ nghĩa option ở tier hiện đại + chưa xác minh), tạo lại trang 4 "iOS tiered strategy" (tên conformer, các phần còn thiếu của slice 3, input twin), cả EN và VI. Đang làm **3a** (compile trên sim, **CHƯA xác minh trên thiết bị**): relaunch background nay là hạng nhất: `resumeAfterRelaunch()` rebuild vòng `liveUpdates` + `CLBackgroundActivitySession` + (iOS 18+) `CLServiceSession(.always)` từ `didFinishLaunching`, trước JS; `LiveUpdatesDriver` giữ service session suốt phiên (`TODO(live-relaunch)` đã xử lý). Đang làm **3b** (compile trên sim, **CHƯA xác minh trên thiết bị**): `TrackingController` + ba protocol callback của nó (`LocationDriverDelegate`, `RegionMonitorDelegate`, `LocationEngine.Listener`) là `@MainActor`, nên bất biến "mọi thứ trên main" được compiler ép buộc: các biên ngoài-actor (giao hàng CoreLocation, các hop `CLMonitor`/liveUpdates, ticker, callback sync URLSession) vào qua `MainActor.assumeIsolated` / `Task { @MainActor }`, và façade Expo hop bằng `await MainActor.run`; `Config.load()` nay phủ các key đã lưu lên một default thay vì fail toàn bộ decode khi thiếu field (robust khi migrate). Toàn bộ M1 nay đã compile; phần còn lại là phần cứng. Cũng xử lý `TODO(oem-wake)`. **Xác minh một phần trên iPhone thật (2026-12-16, 12 Pro Max, iOS 27.2):** tier hiện đại nay đã chạy trên thiết bị thật. Xong **stop/teardown**: `stop()` giải phóng vòng `liveUpdates`, `CLBackgroundActivitySession`, `CLServiceSession` và `CLMonitor` (qua `RegionMonitor.teardown()`), nên chỉ báo vị trí tắt và iOS ngừng relaunch app đã bị force-quit. Xong **Biên EXIT của `CLMonitor`** kích hoạt trên thiết bị (nền ENTER → dwell → EXIT → ENTER lại). Xong **Giao hàng `CMMotionActivityManager → onActivity`**. Vẫn chưa trên thiết bị: self-pause/resume, *giao hàng* `liveUpdates` ở nền/suspended, `CLServiceSession(.always)` của iOS 18, và một lần OS relaunch thật trong lúc đang có phiên tracking (`TODO(live-verify)`) |
| M2: Geofence paging ("infinite geofencing") | Đã làm, CHƯA verify thiết bị | Chia 2 PR. Xong **1**: `GeofencePager`, lớp quyết định thuần (cặp song sinh): N gần nhất + proximity fence tự tính bán kính + diff on/off, 7 test JVM. Xong **2**: ghép vào cả hai `TrackingController`: `repageGeofences()` đăng ký tập đã page, ra khỏi proximity fence thì re-page (không cần JS, invariant #4), phát `geofenceschange`; tập id đang giám sát được lưu bền (SharedPreferences/UserDefaults) để sống qua process death; add/remove geofence định tuyến qua controller (invariant #1); `GeofenceEngine.sync` legacy của iOS giờ reconcile để khớp tầng CLMonitor. Đã verify biên dịch cả hai nền tảng. Knob `geofenceProximityRadius` cố ý **không** expose: bán kính được tính tới mép của geofence chưa giám sát gần nhất (đảm bảo mạnh hơn bán kính cố định). Đã giảm rủi ro: bản thân đường biên `CLMonitor` nay đã kích hoạt trên iPhone thật (EXIT đã xác minh 2026-12-16, xem M1). Còn lại: bài đi bộ ~500 fence trên phần cứng để kiểm riêng phần re-page (`TODO(paging-verify)`); wake khi ra khỏi proximity vẫn chịu chung rủi ro OEM chặn broadcast / trễ region 3-5 phút như phần còn lại của đường geofence |
| M3: Android headless JS | Code xong, chưa kiểm chứng thiết bị | `HeadlessDispatcher` đã hiện thực qua `AppLoaderProvider`; `TODO(headless-verify)` |
| M4: Cheap parity wins | Đang làm | Xong `isAutoStartEnabled()`; Xong chống trùng activitychange (sự kiện + hàng audit); Xong dừng giám sát geofence khi `stop()`. Còn lại: ~18 option config, bước disclosure cho `requestPermission`, docs `enableBackgroundLocation:false` là đường chính, bộ lọc speed-jump (`TODO(speed-jump)` ×2) |
| M5: Hiển thị tracking trực tiếp | API thư viện chưa build; có bản tham chiếu trong examples | Thiết kế 3 tier đã ghi. API notification-template / điểm mở rộng UI ở tầng thư viện vẫn chưa build, nhưng đã có bản chạy được trong `examples/food-delivery/app`: iOS Live Activity (ActivityKit) và Android 16 Live Update (ProgressStyle), chạy theo đơn hàng đang giao (`modules/live-activity`, `modules/live-update`, `services/liveActivity.ts`). iOS Live Activity đã thử trên thiết bị; Android Live Update cần Android 16 (no-op trên máy cũ hơn) |
| M6: Deferred | Chưa lên kế hoạch | `watchPosition`, fallback không GMS, iOS background `URLSession`, logger |

**Khoảng trống kiểm chứng** (không phải milestone, theo dõi tính trung thực, xem [CLAUDE.md](../CLAUDE.md)):

- Một phần. iOS trên **iPhone thật** đã chạy lần đầu (12 Pro Max, iOS 27.2). Đã xác minh: stop/teardown, EXIT của `CLMonitor`, giao hàng `onActivity` (bên dưới). Còn hở: *giao hàng* `liveUpdates` ở foreground/nền/suspended, xác nhận từ các hàng SQLite
- Một phần. Đường `liveUpdates` iOS 17+ (slice 2a) đã chạy trên thiết bị (các app example khởi động nó trên iPhone thật), nhưng self-pause/resume và *giao hàng* nền/suspended chưa được xác nhận từ các fix đã lưu, và một lần OS relaunch thật trong lúc đang có phiên tracking thì vẫn chưa quan sát được (`TODO(live-verify)`)
- Đã kiểm chứng. Region monitoring `CLMonitor` iOS 17+ (slice 2b): **biên EXIT đã xác minh trên iPhone thật** (2026-12-16): nền ENTER → dwell nhiều giờ → EXIT → ENTER lại, đã lưu. (Bài đi bộ ~500 fence để kiểm re-page vẫn còn chờ, xem M2.)
- Đã kiểm chứng. Đường `CMMotionActivityManager → onActivity` trên iOS đã xác minh trên iPhone thật (CoreMotion không có trên simulator); nó nhảy đủ nhiều để thúc đẩy phần chống trùng activitychange
- Đã kiểm chứng. **HTTP batch sync (Android)** đầu-cuối đã xác minh trên thiết bị (2026-12-16): đường queue → `SyncWorker` → `POST` của thư viện đẩy các hàng gieo bằng `insertLocation` tới một server HTTP thật, 2xx làm cạn hàng đợi, và `sync()` trên hàng đợi rỗng là no-op đúng. Cần một fix thật: R8 full mode strip mất `OverwritingInputMerger` của WorkManager, làm mọi job fail trước `doWork()`; consumer ProGuard rules nay giữ mọi `InputMerger`. HTTP sync **iOS** (`SyncService.swift`) vẫn chưa xác minh

> Không nằm trong roadmap đánh số nhưng **đã xong + kiểm chứng**: các audit row `event` (`motionchange`/`geofence`/`activitychange`) và luồng battery-optimization / OEM auto-start. Xem bảng trạng thái trong CLAUDE.md.

### Xác minh iOS trên thiết bị thật với Apple ID *miễn phí*

**Không** cần tài khoản Apple Developer Program trả phí ($99/năm) để đóng các khoảng trống xác minh
iOS ở trên. Một Apple ID miễn phí + provisioning "personal team" của Xcode là đủ để chạy lên iPhone
của chính bạn, và đủ cho mọi thứ cần xác minh ở đây, vì background location dựa trên một background
mode trong `Info.plist` (config plugin đã khai báo sẵn) cộng với một quyền runtime, **không** dựa
trên entitlement trả phí.

Những gì tài khoản miễn phí chặn: Push Notifications, App Groups, iCloud, Associated Domains, và
location **push** service extension (`CLLocationPushServiceExtension`). Chỉ cái cuối liên quan tới ta,
và nó phục vụ đường sống sót sau **force-quit**, vốn là anti-goal cố ý (xem `parity.md`), nên không
có mục nào trong danh sách xác minh slice 2/3 bị chặn. `liveUpdates`, `CLBackgroundActivitySession`,
`CLServiceSession(.always)`, geofencing `CLMonitor` và OS background-relaunch đều ký và chạy được.

Các bước (dùng harness dev-build trong `example/`):

1. Thêm Apple ID trong Xcode → Settings → Accounts (miễn phí; không cần đăng ký).
2. Mở `example/ios/bggeoexample.xcworkspace`, chọn target `bggeoexample` →
   Signing & Capabilities → "Automatically manage signing" → Team = *(Tên bạn) (Personal Team)*.
   Xcode có thể cần đổi bundle id cho duy nhất.
3. Từ `example/`: `npx expo run:ios --device`, rồi chọn thiết bị thật.
4. Trên điện thoại: Settings → General → VPN & Device Management → tin cậy chứng chỉ developer.

Những lưu ý quan trọng cho đúng các test này:

- **Hết hạn sau 7 ngày.** Provisioning profile miễn phí ngừng mở app sau 7 ngày. Ổn cho một phiên
  test; không ổn cho soak nhiều tuần không giám sát.
- **Rút cáp trước khi test relaunch.** Debugger của Xcode giữ app sống và che mất hành vi thật
  suspend → terminate → OS-relaunch (`TODO(live-verify)`). Mở app từ màn hình chính, rút cáp, để nó
  tự background/suspend.
- **Đọc kết quả từ SQLite, không phải UI**: cùng cách dùng trên Android. Lấy app container qua
  Xcode → Window → Devices and Simulators → thiết bị → app → "Download Container", và soi các hàng
  `location` (`event`, `geofence_*`, `is_moving`, timestamp). Log trực tiếp qua Console.app, lọc theo app.

Đây là thứ lật hàng OS-terminate/boot trong `parity.md` từ "đang làm" sang "xong".

## Context

Repo vừa đẩy lên `anhtuank7c/expo-background-geolocation` (private). Sơ đồ
`docs/expo-background-geolocation.drawio` có 7 trang và mô tả kiến trúc đích: 6 lớp, state machine
sinh đôi, wake path của Android, chiến lược iOS chia tầng, sync claim/release, geofence paging và
thứ tự xin quyền. Code hiện có là scaffold **chưa từng compile**. Theo lựa chọn của bạn, kế hoạch
**đi đúng thứ tự roadmap trong CLAUDE.md**: viết lại iOS lên API CoreLocation mới trước, rồi geofence
paging, Android headless và các option parity. Phase 0 chỉ làm những gì *bắt buộc* để có thể build
và test được bất cứ thứ gì.

Môi trường đã kiểm tra:
- Máy này (Windows) có Android SDK 33/36/37 và JBR của Android Studio, nên **build Android ở đây được**.
- iOS: **bạn build và test trên Mac riêng**. Mình viết code, bạn chạy `expo run:ios` hoặc `xcodebuild test`
  rồi gửi log về.
- Thiết bị thật: có cả iPhone lẫn Android.
- npm hiện tại: `expo@58.1.1`, `expo-modules-core@58.2.1` (iOS floor **16.4**, Swift 6.0),
  `react-native@0.88.1`, `@expo/config-plugins@58`.

Khảo sát code tìm được các vấn đề chính, sẽ được xử lý trong các phase bên dưới:
- `package.json` ghim `expo-modules-core ^2.5.0`, sai major.
- `example/` thiếu `package.json`, nên không chạy được.
- Plugin luôn thêm UIBackgroundMode `fetch`, trái với `docs/platform-compliance.md`.
- iOS có hai bug chết người:
  - (a) `TrackingController.swift:56` gọi `machine.start()` sau `restore(.moving)`, nhưng `start()` bỏ qua khi
    state ≠ STOPPED, nên **GPS không bật lại sau relaunch**. Kotlin cũng có guard này.
  - (b) `Timer.scheduledTimer` được tạo trên queue không có run loop, nên **ticker và timeout
    getCurrentPosition không bao giờ chạy**.
- `LocationStore.swift`:
  - `bindText` dùng `SQLITE_STATIC` với con trỏ tạm.
  - IN-list ghép chuỗi, nên có thể bị SQL injection qua geofence id.
- `Config.swift`: decode kiểu all-or-nothing, thêm một field là mất toàn bộ config đã lưu.
- Twin drift:
  - Tên effect lệch nhau: `SetStationaryGeofence` vs `setStationaryRegion`.
  - Swift thiếu `intervalMs`.
  - `updateConfig` vs `update(config:)`.
  - Cả hai bản đều gọi API nền tảng để tính khoảng cách, nên không unit test thuần được.
- Podspec khai báo tvOS và còn `REPLACE_ME`.
- `docs/` có bản `.drawio` thứ hai lệch với `diagrams/`, mà `diagrams/` mới là nguồn chuẩn.

---

## Phase 0: Điều kiện tiên quyết (≈1 lượt làm)

Mục tiêu: `npm install`, typecheck, unit test hai state machine và example app chạy được trên cả hai nền tảng.

1. **Dependencies:**
   - `package.json`: `expo-modules-core` → `~58.2`, `expo-module-scripts` → bản mới nhất, `@expo/config-plugins` → `~58`.
   - `plugin/src/*.ts` import từ `expo/config-plugins` để không cần runtime dep.
   - Chạy `npm install`, `npm run typecheck`, `npm run build:plugin`.
   - Sửa CLAUDE.md cho đúng thực tế: dòng "compiles clean" hiện chưa kiểm chứng được.
2. **Example app thật:** thêm vào `example/` các file `package.json` (expo 58, `expo-background-geolocation: "file:.."`),
   `index.js`, `metro.config.js` (watchFolders = `..`, chặn bản react/react-native trùng) và `tsconfig.json`.
   README ghi đúng các bước chạy.
3. **Plugin compliance:** `withIos.ts` bỏ `fetch` mặc định, thêm option opt-in `enableBackgroundFetch`.
4. **Làm state machine thuần thật sự (cả hai twin, cùng một commit):**
   - Tách `distanceBetween` thành hàm haversine thuần trong chính file machine.
   - Chuyển `Fix(from: CLLocation)` ra extension ở `LocationEngine.swift`, để `MotionStateMachine.swift` chỉ cần `import Foundation`.
   - Thống nhất tên effect: `SetStationaryGeofence` / `setStationaryGeofence`, `updateConfig`.
   - Thêm `intervalMs` cho Swift.
   - Sửa bug resume: thêm input `resume()` cho machine sau `restore`. `resume()` phát lại đúng các effect của
     state hiện tại: MOVING thì `StartLocationUpdates`, STATIONARY thì `SetStationaryGeofence`.
     Không nới guard của `start()`.
5. **Test parity chung:**
   - `test-fixtures/motion-scenarios.json` chứa các kịch bản chuỗi input (fix, tick, exit, activity) kèm chuỗi
     effect kỳ vọng.
   - Kotlin: JUnit test trong `android/src/test/...`, chạy bằng `./gradlew :expo-background-geolocation:testDebugUnitTest`
     từ `example/android` trên máy này.
   - Swift: `s.test_spec 'Tests'` trong podspec, chạy bằng `xcodebuild test` trên Mac của bạn.
   - Cả hai đọc cùng một file fixture, nên **một twin lệch là test đỏ**.
   - Việc này buộc lượt compile Android đầu tiên diễn ra ngay ở Phase 0. Kotlin compile được thì mới chạy test
     được, và mình sẽ sửa các lỗi compile đã dự đoán:
     - `askForPermissionsWithPermissionsManager` nhận `Promise` chứ không nhận lambda.
     - `build.gradle` dùng `plugins {}` và khai báo compileSdk.
6. **Podspec:** bỏ tvOS, `platform :ios, '16.4'` (bằng floor của Expo 58), điền homepage và source.
7. **Docs hygiene:**
   - Gộp hai chỉnh sửa edge (`geoe13`, `geoe15`) từ `docs/*.drawio` vào `diagrams/*.drawio` rồi xoá bản trong `docs/`.
   - Sửa các câu khẳng định quá mức trong `architecture.md`:
     - "crash loses nothing and duplicates nothing": thực tế crash sau POST, trước khi delete thì sẽ gửi trùng.
     - "costs almost nothing": chưa đo.
     - "correct for iOS 15".

**Xong Phase 0 khi:**
- `npm run typecheck` sạch.
- Kotlin unit test xanh trên máy này.
- `example` lên được màn hình trên Android thật.
- Swift test xanh và `expo run:ios` lên màn hình trên Mac. Việc này cần bạn chạy.

---

## Milestone 1: Viết lại iOS theo tầng (roadmap #1)

Bám trang "iOS tiered strategy". Floor thực tế là **16.4**, nên có ba tầng:

| Tầng | Điều khiển phần cứng | Quyền | Region | Ai quyết định stop |
|---|---|---|---|---|
| 16.4-16.x | `CLLocationManager` (giữ đường cũ, đã sửa bug) | `requestAlwaysAuthorization` | `CLCircularRegion` | `MotionStateMachine` |
| 17 | `CLLocationUpdate.liveUpdates` + `CLBackgroundActivitySession` | phiên ngầm | `CLMonitor` | nền tảng (machine làm *policy*) |
| 18+ | như 17 | `CLServiceSession(.always)`, chỉ tạo khi app **ở foreground** | `CLMonitor` | nền tảng |

> **Được `expo-location/next` của chính Expo (SDK 58) xác nhận.** Module mới của Expo được xây đúng
> trên stack này: `CLLocationUpdate.liveUpdates` + `CLBackgroundActivitySession`, `CLServiceSession(.always)`
> trên iOS 18+, với relaunch significant-change chỉ ở fallback `CLLocationManager` cũ. Điều này xác nhận
> độc lập cách chia tier ở trên. Chỗ khác biệt cố ý duy nhất: `expo-location/next` **bỏ qua**
> `CLLocationUpdate.isStationary` và nhường hoàn toàn pause/resume cho OS, trong khi `LiveUpdatesDriver`
> của ta đọc nó và định tuyến qua `onPlatformStationary` nên `motionchange`, đoạn odometer và row kiểm
> toán wake đều sống sót. Source của họ là một bản tham chiếu được bảo trì cho slice 3, nhưng lưu ý
> đường background của họ tạo `CLServiceSession(.always)` mà **không bảo vệ điều kiện khởi động ở
> foreground**; hãy giữ kỷ luật của ta. Bản đối chiếu đầy đủ ở `architecture.md` → "iOS: nền tảng giờ đã
> làm một phần công việc của chúng ta".

Thiết kế:
- **`ios/LocationDriver.swift`:** protocol gồm `start(config)`, `stop()`, `requestSingleFix` và callback `onFix` / `onStationaryHint`.
  - `LegacyLocationDriver`: tách từ `LocationEngine.swift` hiện tại.
  - `LiveUpdatesDriver` (`@available(iOS 17, *)`):
    - Chạy một `Task` lặp `CLLocationUpdate.liveUpdates(liveConfig)`.
    - Giữ `CLBackgroundActivitySession` suốt phiên tracking.
    - `activityType` được map sang `LiveConfiguration`.
    - `distanceFilter` co giãn được áp **bằng phần mềm**: bỏ fix gần hơn filter hiệu dụng, vì liveUpdates không có distanceFilter.
- **`ios/RegionMonitor.swift`:** protocol, gồm `LegacyRegionMonitor` (`CLCircularRegion`) và `CLMonitorRegionMonitor`.
  - Đúng **một** monitor tên `"expo-bg-geo"` sống suốt process.
  - `for await` trên `events` đúng một lần.
  - Coi `unmonitored` là tín hiệu đã vượt cap.
- **Twin:**
  - Thêm input `onPlatformStationary(isStationary:)` vào **cả hai** machine. Input này cho phép nền tảng xác nhận đứng
    yên, thay cho bộ đếm `stopTimeout`.
  - Android không gọi input này; điều đó được ghi rõ trong KDoc.
  - Có kịch bản trong fixture.
- **`TrackingController.swift`:**
  - Chọn driver và monitor theo `#available`.
  - Ở tầng 17+, controller bỏ qua `StartLocationUpdates`/`StopLocationUpdates`/`SetStationaryGeofence` vì
    nền tảng tự pause/resume. Vẫn thực thi `RecordLocation`, `EmitMotionChange` và odometer, đúng chú thích
    "Only the effect EXECUTION is tiered".
- **Relaunch:** `BackgroundGeolocationAppDelegate` dựng lại ngay trong `didFinishLaunching` các thứ sau:
  - liveUpdates loop
  - `CLBackgroundActivitySession`
  - `CLServiceSession` (18+)
  - `CLMonitor`

  Apple yêu cầu dựng lại sớm, không đợi JS.
- **Threading:** controller chạy trên `@MainActor`; timer chạy trên main run loop; `SyncService` hết data race
  trên biến `assertion`. Việc này sửa bug (b).
- **Store và config:**
  - `SQLITE_TRANSIENT`.
  - IN-list dùng tham số `?`.
  - `Config` decode từng field bằng `decodeIfPresent` và có default.
  - `merged(with:)` bỏ key sai kiểu thay vì bỏ cả patch.
- **Docs:** cập nhật `docs/architecture.md`, trang 4 "iOS tiered strategy" trong `diagrams/*.drawio` và `docs/parity.md`.

**Kiểm chứng (bạn chạy trên Mac và iPhone):**
- Swift unit test và parity fixture xanh.
- Ghi log theo kịch bản: đi bộ → đứng yên 10 phút → đi tiếp, ở cả foreground và background.
- Relaunch sau khi hệ thống kill app: dùng Xcode "Debug → Simulate Background Fetch", hoặc kill bằng memory
  pressure, **không** force-quit.
- Ghi rõ iOS version nào đã thử. Với iOS 26, ghi lại hành vi relaunch thực tế như cảnh báo ở trang 4.

---

## Milestone 2: Geofence paging (roadmap #2), cả hai nền tảng. ĐÃ LÀM, CHƯA verify thiết bị

Đã ship qua 2 PR. Có hai điểm cố ý khác với phác thảo bên dưới:

- **`GeofencePager` (thuần, cặp song sinh, PR 1):** `plan(all, lat, lon, capacity, previouslyMonitored)` xếp hạng
  bằng Haversine và trả về `{monitored, proximity?, turnedOn, turnedOff}`; `planWithoutLocation(...)` lo trường hợp
  chưa có fix đầu tiên. `N = cap − 2` (mỗi slot cho stationary và proximity fence): iOS 18, Android 98. Có unit test
  trên JVM (`GeofencePagerTest`, 7 ca), độc lập thiết bị như state machine.
- **Ghép vào controller (PR 2):** `TrackingController.repageGeofences()` (cả hai nền tảng) chạy pager, reconcile OS
  monitor, lưu bền tập id đang giám sát (SharedPreferences / UserDefaults), và phát `geofenceschange {on, off}`. Ra
  khỏi proximity fence dành riêng (`PROXIMITY_ID`) sẽ re-page; đường này chạy **không cần JS** (invariant #4): chỉ
  đọc SQLite + prefs + fix kích hoạt. Add/remove geofence được chuyển khỏi façade module vào controller (invariant
  #1) để mọi thay đổi đều re-page.
- **Khác biệt 1: `geofenceProximityRadius` không phải knob config.** Bán kính proximity được tính để chạm mép gần
  của geofence *chưa giám sát* gần nhất (sàn ở `MIN_PROXIMITY_RADIUS_M`), nên thiết bị không thể chạm geofence chưa
  giám sát mà không cắt qua proximity fence trước. Một `geofenceProximityRadius` cố định (mặc định thương mại 1000 m)
  sẽ *phá vỡ* đảm bảo đó trong tập dày: thiết bị vào geofence chưa giám sát trong khi vẫn ở trong proximity fence.
  Có thể expose sau dưới dạng override tùy chọn; tự tính bán kính là mặc định an toàn và là lý do không thêm config.
- **Khác biệt 2: không có truy vấn SQL "N gần nhất".** Việc xếp hạng nằm trong pager thuần trên `store.geofences()`,
  không qua truy vấn bounding-box trong `LocationStore`. Ổn ở quy mô hàng trăm fence; xem lại nếu người dùng nạp hàng
  chục nghìn.
- **Bất đối xứng reconcile (ghi trong code):** Android re-page *tăng dần* (chỉ (đăng ký lại) fence mới gần nhất) vì
  `GeofencingClient` kích lại initial-enter trigger với bất kỳ fence đăng ký lại nào. Cả hai tầng iOS reconcile theo
  toàn bộ danh sách (đăng ký lại một region đang giám sát không kích lại), nên controller lái iOS bằng một
  `sync(full)`: việc này đòi dạy `GeofenceEngine.sync` legacy biết reconcile, khớp với tầng CLMonitor.

**Còn phải verify (`TODO(paging-verify)`):** trên máy thật, nạp ~500 fence quanh vị trí, đi ra khỏi proximity fence
và xác nhận `geofenceschange` cùng ENTER/EXIT trên fence mới. Việc này chịu chung rủi ro OEM chặn broadcast và trễ
region 3-5 phút như phần còn lại của đường geofence/wake. Đừng gọi paging là chạy đầu-cuối cho tới khi có bài test
đó.

---

## Milestone 3: Android headless JS (roadmap #3)

**Trạng thái: code xong, chưa kiểm chứng trên thiết bị.** `HeadlessDispatcher.kt` khởi động React runtime của
app mà không cần Activity qua `AppLoaderProvider` của expo-modules-core 58 (loader `react-native-headless`, theo
cách `expo-task-manager` làm) và chạy task qua `HeadlessJsTaskContext` công khai của React Native, không dùng
reflection. Hai rủi ro nêu dưới đây đã được xử lý trong code:

- `getLoader()` trả về null thì chỉ ghi log (sự kiện đã được lưu nên không mất gì).
- `invalidateApp` chỉ phá ReactHost dùng chung khi không có Activity nào chiếm nó (`RNHeadlessAppLoader` kiểm tra
  `lifecycleState == BEFORE_CREATE`), và chỉ được gọi khi không còn headless task nào.

- **Kiểm chứng (`TODO(headless-verify)`):** kill process, đi ra khỏi stationary fence với `enableHeadless` bật, và
  xác nhận callback `registerHeadlessTask` chạy (xem bằng logcat).

## Milestone 4: Cheap parity wins (roadmap #4)

Gom khoảng 18 option nhóm "vài dòng" trong `docs/parity.md` thành 2-3 batch. Mỗi option chạm đủ 4 nơi: `types.ts`,
`Config.kt`, `Config.swift`, `parity.md`. Option nào ảnh hưởng quyết định thì có test fixture. Đi kèm
milestone này là phần compliance:
- `requestPermission()` có bước disclosure (`backgroundPermissionRationale`).
- Docs coi `enableBackgroundLocation: false` là đường chính.
- Xong. **Đọc trạng thái auto-start của OEM (độ tin cậy, Android), đã ship.** `isAutoStartEnabled()` trả về
  tri-state (`enabled` / `disabled` / `unknown` cho OEM không hỗ trợ), đọc app-op auto-start (`10008`) của
  MIUI bằng reflection nên `openSettings('autostart')` không còn fire-and-blind; hạ về `unknown` trên ROM
  không phải MIUI hoặc khi API bị dời, thay vì đoán. Đã kiểm chứng trên thiết bị MIUI 12.5 (mapping
  `MODE_ALLOWED`/`MODE_IGNORED` được A/B trên phần cứng). Xem `docs/integration.md` §7 và `docs/parity.md`.

## Milestone 5: Hiển thị tracking trực tiếp: template notification + điểm mở rộng UI

UI "live tracking" phong phú, gồm ticker quãng đường/thời lượng trong notification Android, Live Activity của
iOS, chip Dynamic Island / "Live Updates" (Android 16), là **điểm nhấn, không phải lõi**, và phần lớn là
UI của *app*. Dự án giữ nguyên tắc không dựng UI (anti-goal: "một thư viện không nên dựng UI", cùng quy tắc
từ chối `locationAuthorizationAlert`). Nên milestone này ship **cơ chế, không phải chính sách**: thư viện chỉ
sở hữu notification bắt buộc của Android, và lộ ra dữ liệu + tín hiệu mà app cần để tự dựng phần còn lại.

Ba tầng, mỗi tầng opt-in; thư viện không bao giờ import ActivityKit hay ship widget:

- **Tier 0: Baseline (thư viện sở hữu).** Notification FGS bắt buộc của Android có thêm **template** với token
  (`{odometer}`, `{distance}`, `{speed}`, `{elapsed}`) để ngay cả mặc định cũng hiện text động. Hạ tầng đã
  ~80%: `TrackingService.buildNotification` đã đọc `config.notificationText`, và `updateNotification(context,
  isMoving)` đã phát lại khi đổi trạng thái chuyển động: còn thiếu là render template theo odometer trực
  tiếp, có **throttle** (không phải mỗi fix ~3s: spam notification + hao pin). Gộp với `locationTemplate`
  (roadmap #4, cùng cơ chế). Tier 0 trên iOS = không gì ngoài pill của OS.
- **Tier 1: App điều khiển, foreground/còn sống (đã hỗ trợ).** App lắng nghe các event `onLocation` /
  `onMotionChange` sẵn có và tự dựng Live Activity (iOS) / promoted notification (Android). Không cần dựng
  gì thêm: chỉ cần tiếp tục phát event tốt.
- **Tier 2: App điều khiển, background/suspended (phần cần thiết kế).** Live Activity / Live Update phải cập
  nhật **khi JS đã chết**, nhưng event của ta đi qua JS, vốn dừng ngay khi app suspend. Cách sửa không-UI:
  phát một **tín hiệu phía native ở bước lưu trữ** (không phải ở chỗ emit JS), để nó cũng kích hoạt trên
  đường headless/wake: invariant #4 (wake chạy không cần JS) và #5 (lưu trước khi emit).
  - **iOS:** post một notification `NotificationCenter` (vd `.backgroundGeolocationDidUpdateLocation`) để code
    ActivityKit của app lắng nghe.
  - **Android:** phát local broadcast, hoặc cho app đăng ký một interface kiểu `NotificationContentProvider`
    mà service gọi khi dựng lại notification; tùy chọn `requestPromotedOngoing` trên API 36+ cho chip Live
    Updates trên status bar (nâng cấp tiệm tiến, phụ thuộc OEM).

Không có Tier 2, "lộ event và để họ tự dựng" là một cái bẫy chỉ chạy khi app còn thức. Tín hiệu native đó là
thứ duy nhất ta thực sự nợ app.

Config mới/bị ảnh hưởng: mở rộng `NotificationConfig` (`template`, `promoteOngoing?`), đụng `types.ts`,
`Config.kt`, `Config.swift`, `docs/parity.md`. **Kiểm chứng** phải gồm một lần chạy *backgrounded*: xác nhận
text notification Android tiến triển và tín hiệu Tier 2 kích hoạt trên đường wake khi JS vắng mặt.

## Milestone 6: Deferred

`watchPosition`, background `URLSession` trên iOS, logger. Chưa lên kế hoạch chi tiết.

**Fallback `LocationManager` không-GMS: ĐÃ LÀM (chỉ location), CHƯA verify trên thiết bị.** Một
interface `LocationProvider` (`GmsLocationProvider` / `AndroidLocationProvider`) nay backing cập nhật
liên tục và single fix, chọn bởi config `locationProvider` (`'auto' | 'gms' | 'android'`, mặc định
`'auto'` = GMS-nếu-có-else-framework). Phần chọn thuần (`LocationProvider.choose`) có test JVM; đường
framework `LocationManager` biên dịch và test đơn vị pass nhưng **chưa chạy trên thiết bị không-GMS**.
Vẫn chỉ-GMS, nên chưa xong cho thiết bị thực sự không-Play-Services: **nhận dạng hoạt động** (không có
tương đương framework) và **geofencing** (`GeofencingClient`, cơ chế wake đứng yên), theo dõi bằng
`TODO(gms-free-geofence)`. `play-services-location` vẫn là dep `implementation`, nên đây là công tắc
runtime, chưa phải binary không-GMS, cùng đánh đổi mà `expo-location/next` chọn.

> **Được `expo-location/next` của Expo (SDK 58) xác nhận.** Module mới của họ ship một `LocationProvider`
> Android cắm-thay-được: `.Gms()` (fused của Play Services), `.Android()` (framework `LocationManager`,
> không cần Play Services) và `.Fallback([...])` (thử theo thứ tự), xác nhận cả nhu cầu lẫn hình hài của
> đường không-Play-Services, và là bản tham chiếu được bảo trì để làm nốt nửa geofence/activity.

**Opt-out HTTP sync: `enableHttpSync` (`TODO(http-sync-optout)`).** Làm cho *bề mặt khai báo* của
uploader có sẵn có thể bỏ được, dành cho các app chỉ luôn tự mang transport của mình (rút queue trong
JS; xem `architecture.md` "Core và tùy chọn: queue chính là hợp đồng"). Uploader vốn đã nằm im ở runtime
khi không cấu hình `url`, nên việc này là cắt bớt dấu chân permission / dependency / background-mode mà
một reviewer của store nhìn thấy, không phải chuyện đúng/sai. Hai tầng, cùng một đánh đổi
binary-so-với-công-tắc-runtime như đường GMS-free phía trên:

- **Tầng A: opt-out bề mặt khai báo (khả thi, ~1 lượt plugin).** Thêm `enableHttpSync?: boolean`
  (mặc định `true`) vào `BackgroundGeolocationPluginProps` trong `plugin/src/index.ts`, luồn vào cả hai
  sub-plugin:
  - Android (`withAndroid.ts`, `buildPermissions`): khi `false`, bỏ `INTERNET` và `ACCESS_NETWORK_STATE`
    khỏi mảng permission (cả hai hiện được thêm vô điều kiện).
  - iOS (`withIos.ts`): khi `false`, ép tắt `UIBackgroundMode` `fetch` bất kể `enableBackgroundFetch`
    (cùng một mối lo), và không thêm gì khác. Không có usage-description nào trong plist gắn với upload.
    Quy tắc ưu tiên cần tài liệu hóa: `enableHttpSync: false` thắng `enableBackgroundFetch: true`.
  - Phần Kotlin/Swift của uploader vẫn được biên dịch vào nhưng vốn đã là no-op khi không có `url`, nên
    việc này không có rủi ro runtime: nó chỉ thu nhỏ những gì app khai báo. Tài liệu hóa trong `modules.md`
    và `parity.md`.
  - Chi phí: không đáng kể. Điểm tinh tế duy nhất là ưu tiên `enableBackgroundFetch` trên iOS ở trên. Gộp
    việc này với công việc compliance của Milestone 4: cùng chủ đề "thu nhỏ bề mặt khai báo" như
    `enableBackgroundLocation: false`.

- **Tầng B: compile-out khỏi binary thật sự (hoãn lại, lớn hơn).** Gỡ `SyncWorker.kt` + dependency
  `androidx.work` và `SyncService.swift` khỏi build để các byte biến mất. Không tương xứng trong một Expo
  module, nên bị hoãn:
  - Android: một config plugin sẽ phải loại trừ source khỏi `sourceSets` và làm cho `androidx.work` trở
    nên có điều kiện trong `android/build.gradle`; WorkManager cũng có thể đến qua transitive, nên không
    chắc gỡ sạch được.
  - iOS: podspec biên dịch mọi `ios/*.swift`; loại trừ một file theo từng app nghĩa là viết lại danh sách
    source, và các call site trong `TrackingController` (`syncNow`, `SyncService.shared.sync`) phải biên
    dịch thành no-op sau một cờ compile-time của Swift (ví dụ `-D BGGEO_NO_SYNC`).
  - Đây cùng một đánh đổi mà `locationProvider` GMS-free thực hiện (công tắc runtime bây giờ, binary gọn
    hơn thì hoãn). Không đáng làm cho tới khi có nhu cầu cụ thể về binary nhỏ hơn, và lý tưởng là chỉ sau
    khi uploader được kiểm chứng đầu-cuối, để không compile-out một đường chưa được chứng minh rồi lại phải
    đấu nối lại.

---

## Cách làm việc xuyên suốt

- Mỗi phase hoặc milestone là một nhánh và một PR vào `main`. Commit nhỏ. Hai twin luôn đổi trong cùng commit.
- Cập nhật bảng [Tổng quan trạng thái](#tổng-quan-trạng-thái) trong cùng PR với phần việc tương ứng.
- Không có dòng nào trong README hay docs nói "works" hay "tested" cho tới khi nền tảng đó đã build và chạy
  trên máy thật. Mỗi milestone cập nhật bảng "Current status" trong CLAUDE.md theo đúng những gì đã kiểm chứng.
- iOS: mình không compile được, nên mỗi lượt Swift kết thúc bằng danh sách lệnh để bạn chạy trên Mac, kèm
  những điểm cần nhìn trong log.

**Bước tiếp theo khi plan được duyệt:** bắt đầu Phase 0 trên nhánh `chore/phase-0-toolchain`.
