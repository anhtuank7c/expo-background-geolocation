# Kiến trúc

> [English](architecture.md) và **Tiếng Việt**. Bản tiếng Anh là bản chính; bản này là bản dịch thứ cấp.

> Diagrams: `diagrams/expo-background-geolocation.drawio`, trang **"Layer architecture"**.

![Kiến trúc phân lớp: sáu lớp trên cả hai nền tảng, với singleton điều phối sống lâu hơn lớp façade module dùng một lần](../diagrams/exports/layer-architecture.png)

## Phiên bản một đoạn

Một app chỉ nói chuyện với facade TypeScript. Facade gọi một native Expo module, vốn
là một façade khai báo mỏng bọc quanh một singleton `TrackingController` sống xuyên suốt
tiến trình. Controller sở hữu một `MotionStateMachine` thuần quyết định *điều gì nên xảy ra*,
và một tập các engine thực thi điều đó qua các API nền tảng. Mỗi vị trí được ghi vào SQLite
trước khi được phát ra JS, và được upload từ queue bởi một đường sync riêng. State bền vững
nằm trong key-value storage và SQLite, không bao giờ nằm trong bộ nhớ, vì hệ điều hành có thể
khởi động đoạn code này trong một tiến trình không có UI và không có JavaScript.

## Bốn lớp

### 1. TypeScript (`src/`)

Lớp duy nhất mà một app import. Ba file:

| File | Vai trò |
|---|---|
| `types.ts` | `Config`, `Location`, `Geofence`, event payload, enum dạng const-object |
| `BackgroundGeolocationModule.ts` | Binding `requireNativeModule`, được định kiểu theo event map |
| `index.ts` | Facade `BackgroundGeolocation`: validation, bọc subscription, đăng ký headless |

Lớp này không giữ state nào và không ra quyết định gì ngoài việc validate input. Nó tồn tại để
cung cấp một bề mặt tiện dụng, định kiểu nghiêm ngặt, phủ lên hai bản hiện thực native.

Các enum là object `as const` thay vì `enum` của TypeScript, nên chúng sống sót qua Babel dưới
`isolatedModules` và dùng được như giá trị runtime.

### 2. Façade của native module

`BackgroundGeolocationModule.kt` / `BackgroundGeolocationModule.swift`.

DSL Expo Modules thuần: `Name`, `Events`, `AsyncFunction`, `OnCreate`, `OnDestroy`. Mỗi thân
hàm chỉ một hai dòng ủy thác cho controller.

Lớp này là **thứ bỏ đi được**. Nó được dựng lên và phá đi cùng với React context: khi
fast refresh, khi JS teardown, khi Android đổi configuration. `OnCreate` gắn
`TrackingController.eventSink`; `OnDestroy` tháo nó ra. Không có gì đáng kể khác
diễn ra ở đây.

So với cách tiếp cận TurboModule mà nó thay thế, không có codegen spec, không có
marshalling `ReadableMap`/`WritableMap`, không có stub `addListener`/`removeListeners` và không
có `#ifdef RCT_NEW_ARCH_ENABLED`. `Map<String, Any?>` / `[String: Any]` thuần đi qua
bridge, và `Events(...)` + `sendEvent(...)` thay cho `RCTDeviceEventEmitter`.

### 3. Orchestration

`TrackingController`: một singleton (`object` trong Kotlin, `static let shared` trong Swift).

Nó là singleton chính vì nó phải sống lâu hơn module. Ba điểm vào khác biệt
có thể điều khiển nó:

1. Expo module, khi JS đang chạy
2. `TransitionReceiver` / `BootReceiver` (Android) hoặc `BackgroundGeolocationAppDelegate`
   (iOS), khi hệ điều hành khởi động tiến trình cho một location event và không có JS nào tồn tại
3. `SyncWorker` (Android), chạy trong WorkManager

Trách nhiệm của nó: sở hữu state machine, thực thi các `Effect` mà machine phát ra,
chuyển các quan sát nền tảng thành input cho machine, lưu state bền vững sau mỗi
transition, và chuyển tiếp event tới JS *nếu* có một sink được gắn vào.

`requireInit()` / `initializeIfNeeded()` là idempotent và được gọi ở đầu mỗi
điểm vào, vì bất kỳ điểm vào nào trong số đó cũng có thể là điểm đầu tiên.

### 4. Engine và store

| Thành phần | Trách nhiệm |
|---|---|
| `MotionStateMachine` | Quyết định. Thuần; không có API nền tảng; clock dạng injectable |
| `LocationEngine` | Bật/tắt phần cứng định vị và nhận diện activity |
| `GeofenceEngine` | Đăng ký các OS region: stationary fence nội bộ và geofence của người dùng |
| `LocationStore` | SQLite: upload queue và geofence registry |
| `SyncWorker` / `SyncService` | Upload HTTP với ngữ nghĩa claim/release |
| `TrackingService` (Android) | Foreground service giữ tiến trình sống |

Các engine cố ý để "ngốc". Chúng bật và tắt mọi thứ khi được bảo và chuyển tiếp
quan sát. **Không có policy nào nằm trong chúng**: đó là điều khiến state machine kiểm thử được
độc lập và giữ cho hai nền tảng hành xử giống nhau.

## Vì sao dùng state machine thuần

`MotionStateMachine` tiêu thụ các quan sát và trả về một danh sách giá trị `Effect` để
bên gọi thực thi:

```
StartLocationUpdates(distanceFilter, interval)
StopLocationUpdates
SetStationaryGeofence(lat, lon, radius)
ClearStationaryGeofence
EmitMotionChange(isMoving, fix)
RecordLocation(fix, isMoving)
Log(message)
```

Ba hệ quả đáng để chấp nhận lớp gián tiếp này:

- **Kiểm thử được mà không cần thiết bị.** Những bug khó nhất trong hạng mục này là các bug
  timing trong việc phát hiện dừng. Với một clock injectable chúng trở thành unit test, chứ không
  phải một buổi chiều lái xe.
- **So sánh được giữa các nền tảng.** Bản Kotlin và Swift có thể diff bằng mắt.
- **Một chỗ duy nhất để đổi policy.** Việc tinh chỉnh diễn ra trong một file mỗi nền tảng, không
  rải rác khắp các callback.

Xem `state-machine.md` cho chính thuật toán.

## State bền vững

Không có gì quan trọng nằm trong bộ nhớ. Hệ điều hành có thể giết tiến trình giữa hai event bất kỳ.

| Cái gì | Ở đâu |
|---|---|
| Config | SharedPreferences / UserDefaults, dưới dạng một JSON blob |
| `enabled`, `trackingMode` | SharedPreferences / UserDefaults |
| `motionState`, `odometer` | SharedPreferences / UserDefaults, được ghi sau mỗi transition |
| Location queue | SQLite `locations` |
| Geofence registry (toàn bộ fence, không giới hạn) | SQLite `geofences` |
| Tập id geofence đang giám sát (tập đã page) | SharedPreferences / UserDefaults |

Config là một JSON blob duy nhất thay vì từng key riêng lẻ, để thêm một option không cần
migration, và để một lần ghi không trọn vẹn không thể để lại một config cập nhật dở dang.

`LocationStore` dùng SQLite thô trên cả hai nền tảng (`SQLiteOpenHelper` và `sqlite3` C
API) thay vì Room, Core Data hay một package. Lý do là wake path: store này được
mở từ các broadcast receiver, một foreground service và một WorkManager worker, trong một
tiến trình có thể không có React context. Không có dependency nào giữ cho chuyện đó đơn giản. Nó cũng
loại trừ `expo-sqlite`, vốn cần một JS runtime đang sống.

## Ngữ nghĩa của queue

Upload queue là phần dễ mất dữ liệu nhất nếu làm ngây thơ, nên nó dùng một
claim tường minh:

1. `claimBatch(limit)` chọn các hàng đang pending và đánh dấu chúng `locked = 1` trong một transaction
2. upload
3. khi thành công → `delete(uuids)`
4. khi lỗi tạm thời → `release(uuids)`, thử lại sau
5. khi status nằm trong `httpDropStatuses` → `delete(uuids)`, vì thử lại mãi mãi sẽ chẹn
   cả queue phía sau một bản ghi độc
6. khi khởi động → `releaseAll()`, khôi phục bất cứ thứ gì mà một crash để lại ở trạng thái đã claim

Một crash ở bất kỳ điểm nào cũng không mất gì và không nhân đôi gì.

## Core và tùy chọn: queue chính là hợp đồng

Không phải lớp nào cũng mang cùng một trọng lượng. Pipeline thu thập (quyết định chuyển động,
phần cứng định vị, và queue SQLite bền vững) là giá trị cốt lõi và không thể tách khỏi module.
HTTP sync là một transport tham chiếu: có sẵn và hữu ích, nhưng chỉ là một consumer có thể thay
thế của queue, không thuộc về core.

Ranh giới nằm ở invariant #4 và #5. Đường wake chạy khi không có JS và phải persist ở mức native,
ghi vào SQLite trước mọi thứ khác. Điều đó loại bỏ mọi store ở phía user hoặc do JS cung cấp, nên
persistence không phải là điểm mở rộng. Nó là nền tảng khiến cho việc "thu thập khi app đã chết"
trở nên khả thi ngay từ đầu.

Sync thì khác. Upload không phải là thứ gánh trọng trách cho việc thu thập: một vị trí đã an toàn
ngay khi nó nằm trong SQLite, bất kể có bao giờ được upload hay không. Vì vậy uploader được cố ý
giữ ở khoảng cách với core:

- Nó **opt-in ở runtime.** Khi không cấu hình `url`, cả `SyncWorker` (Android) lẫn `SyncService`
  (iOS) đều no-op. Android còn gate thêm theo `autoSync` và `autoSyncThreshold`. Không có gì được
  upload cho tới khi bạn yêu cầu.
- **Bản thân queue là hợp đồng công khai.** `getLocations(query)`, `getCount()`,
  `destroyLocations()` và `insertLocation()` phơi bày đúng những hàng mà uploader có sẵn rút ra;
  `sync()` kích hoạt uploader đó theo yêu cầu.

### Tự mang transport của bạn

Vì queue là công khai, việc thay thế uploader có sẵn không cần fork và không cần thêm code native:

1. Để trống `url` và tắt `autoSync`.
2. Đọc các hàng đang pending bằng `getLocations()`.
3. Gửi chúng bằng client của riêng bạn (một backend SDK, gRPC, GraphQL, một endpoint có ký, bất cứ
   thứ gì mà cơ chế auth của bạn cần).
4. Khi thành công, gọi `destroyLocations()` để dọn queue.

Đường này chỉ chạy khi JS còn sống. Đó là điều duy nhất mà một transport tùy biến phải từ bỏ, và
đó cũng chính là thứ mà uploader có sẵn tồn tại để cung cấp.

### Vì sao uploader vẫn nằm trong module

Phần của sync đáng giữ ở mức native là phần mà một drainer phía JS không thể tái tạo: rút queue khi
JS đã chết. `SyncWorker` chạy dưới WorkManager, thứ sống sót qua cái chết của tiến trình và qua Doze;
`SyncService` giữ một assertion `beginBackgroundTask` (và dự kiến chuyển sang `URLSession` nền để
upload sống sót cả khi bị suspend, `TODO(background-session)`). Một drainer phía user chỉ chạy ở
foreground, nên việc tách uploader thành một package riêng sẽ đánh đổi mất đúng cái năng lực sync duy
nhất biện minh cho việc nó phải là native. Phần rút ở foreground thì đã miễn phí qua queue API; phần
rút ở nền mới là giá trị gia tăng.

Vậy nên module giữ cả hai, với một ranh giới tường minh: queue là hợp đồng ổn định, uploader là một
implementation mặc định nằm phía sau nó. Nếu uploader có bao giờ bị tách ra về mặt vật lý, đường nối
là queue API, không phải SQLite, và cái giá của việc tách đó là mất khả năng upload ở nền, không phải
mất dữ liệu. Một cờ config-plugin dự kiến, `enableHttpSync` (`TODO(http-sync-optout)`), sẽ loại
bỏ bề mặt khai báo của uploader (permission, dependency, background mode) cho các app chỉ luôn
tự mang transport của mình; nó được phác thảo trong `roadmap.md` và chưa được triển khai.

> Trạng thái: HTTP sync có sẵn chưa được kiểm chứng đầu-cuối (chưa có server nào được đấu nối để
> thử), và `URLSession` nền trên iOS vẫn còn là `TODO`. Cho tới khi cả hai được chạy thật, hãy coi
> uploader có sẵn là một đường tham chiếu và ưu tiên tự-mang-transport nếu bạn cần upload cho
> production ngay hôm nay.

## Geofence paging ("infinite geofencing")

Cả hai nền tảng giới hạn số region giám sát đồng thời (iOS 20, Android 100), nhưng app có thể
đăng ký nhiều hơn thế. Registry trong SQLite không giới hạn; thứ OS thật sự theo dõi là một tập
con đã page, do `GeofencePager` thuần quyết định và `TrackingController.repageGeofences()` áp dụng:

- Giám sát **N cái gần nhất** so với vị trí hiện tại, `N = cap − 2` (chừa một slot cho stationary
  fence và một cho proximity fence): iOS 18, Android 98.
- Bao chúng bằng một **proximity fence** có bán kính chạm mép gần của geofence *chưa giám sát* gần
  nhất (sàn ở `MIN_PROXIMITY_RADIUS_M`). Đây là lý do không expose knob `geofenceProximityRadius`:
  bán kính cố định có thể để thiết bị chạm geofence chưa giám sát mà không cắt qua proximity fence
  trước, điều mà bán kính tính toán ngăn được theo thiết kế.
- Ra khỏi proximity fence sẽ re-page và phát `geofenceschange {on, off}`. Giống wake của stationary
  fence, việc này chạy **không cần JS** (invariant #4): re-page đọc SQLite, prefs và fix kích hoạt,
  còn tập id đang giám sát được lưu bền để phần diff on/off sống qua process death.

`GeofencePager` là một cặp song sinh thuần có unit test JVM, như state machine. Các engine giữ
nguyên sự "ngây thơ": chúng đăng ký đúng tập được trao. Một bất đối xứng do OS ép buộc: Android
re-page *tăng dần* (chỉ đăng ký lại fence mới gần nhất) vì `GeofencingClient` kích lại initial-enter
trigger khi đăng ký lại; cả hai tầng iOS reconcile theo toàn bộ tập (đăng ký lại một region đang
giám sát không kích lại), nên controller lái iOS bằng một `sync(full)` duy nhất.

> Trạng thái: **lớp quyết định** paging đã có unit test và cả hai nền tảng biên dịch được, nhưng
> đường **wake/re-page đầu-cuối chưa được verify trên thiết bị**: nó chịu chung rủi ro OEM chặn
> broadcast và trễ region 3-5 phút như phần còn lại của đường geofence.

## Những khác biệt nền tảng chạm tới kiến trúc

### Android: tiến trình có thể chết, và việc khởi động lại nó bị hạn chế

Wake path là `geofence exit → TransitionReceiver → TrackingController.requireInit() →
khôi phục từ prefs/SQLite → start foreground service`. Giới hạn định hình
mọi thứ: các app nhắm Android 12+ không thể start một foreground service từ
background, và một service kiểu `location` không thể được tạo khi đang ở background
nếu không có `ACCESS_BACKGROUND_LOCATION`.

Hệ quả: foreground service đứng vững suốt cả phiên tracking. Việc tiết kiệm pin
đến từ việc tắt phần cứng định vị khi đứng yên, không phải từ việc dừng
service. Một foreground service rảnh rỗi, không wakelock và không location request, tốn
gần như không gì.

> Trang diagram: **"Android process lifecycle"**.

![Vòng đời tiến trình Android: đường đánh thức từ khi rời stationary fence qua cổng ACCESS_BACKGROUND_LOCATION, cùng với process death và đường boot](../diagrams/exports/android-process-lifecycle.png)

### iOS: nền tảng giờ đã làm một phần công việc của chúng ta

`CLLocationUpdate.liveUpdates` (iOS 17+) tự pause khi đứng yên và tự resume trở lại,
và có thể relaunch một app đã bị terminate ở background khi đã có update sẵn sàng. Điều đó
chồng lấn trực tiếp với cơ chế stationary-geofence của chúng ta, và hệ điều hành làm tốt hơn
vì nó thấy dữ liệu cảm biến mà ta không thấy.

Vì vậy bản hiện thực chia tầng theo deployment target (sàn là **16.4**). Seam là hai protocol:
`LocationDriver` (fix liên tục) và `RegionMonitor` (geofence), do `TrackingController` điều khiển
qua `#available`, nên API bên dưới được tráo theo từng tier mà state machine không cần biết cái nào
đang chạy:

| Target | Điều khiển phần cứng | Authorization | Region |
|---|---|---|---|
| iOS 18+ | `liveUpdates` + `CLBackgroundActivitySession` (`LiveUpdatesDriver`) | `CLServiceSession(.always)`, khởi động ở foreground (**chưa nối**) | `CLMonitor` (`CLMonitorRegionMonitor`) |
| iOS 17 | `liveUpdates` + `CLBackgroundActivitySession` (`LiveUpdatesDriver`) | ngầm | `CLMonitor` (`CLMonitorRegionMonitor`) |
| iOS 16.4-16.x | `CLLocationManager.startUpdatingLocation()` (`LocationEngine`) | `requestAlwaysAuthorization()` | `CLCircularRegion` (`GeofenceEngine`) |

Trên iOS 17+ state machine hạ cấp từ bộ điều khiển phần cứng xuống thành policy engine: elastic
`distanceFilter`, odometer, lọc theo độ chính xác, persistence, sync. Việc phát hiện dừng trở thành
việc của nền tảng, và pause/resume của nền tảng đi vào policy dùng chung qua input twin
`onPlatformStationary(isStationary:)`, điều khiển bởi cờ `platformManagesMotion`, cờ mà Android
không bao giờ set, nên hai bản twin vẫn so sánh được từng dòng.

**Trạng thái: đọc trước khi tuyên bố bất cứ thứ gì chạy được.** Tier Legacy (16.4) là đường
foreground đã xác minh trên simulator ban đầu. Tier iOS 17 (`LiveUpdatesDriver`,
`CLMonitorRegionMonitor`) **đã viết và compile trên simulator nhưng CHƯA xác minh trên thiết bị**:
self-pause/resume, background session, và độ trễ hàng phút của biên `CLMonitor` chỉ có thể thử trên
iPhone thật. Authorization `CLServiceSession(.always)` của iOS 18 và việc rebuild relaunch trong
`AppDelegate` nay **đã nối dây (slice 3):** `resumeAfterRelaunch()` rebuild vòng `liveUpdates`,
`CLBackgroundActivitySession` và (iOS 18+) `CLServiceSession(.always)` của nó từ `didFinishLaunching`,
trước JS; `LiveUpdatesDriver` giữ service session suốt phiên. Phần này **compile trên simulator nhưng
vẫn CHƯA xác minh trên thiết bị**: relaunch, giao hàng background và hành vi session iOS 18 chỉ có thể
thử trên iPhone thật (`TODO(live-verify)`). Phần hardening còn lại của slice 3 nay cũng đã landed
(slice 3b, chỉ compile): `TrackingController` và ba protocol callback của nó là `@MainActor`, nên bất
biến "mọi thứ trên main" được compiler ép buộc (các biên ngoài-actor (giao hàng CoreLocation, các hop
`CLMonitor`/liveUpdates, ticker, các callback sync chạy trên background queue) vào qua
`MainActor.assumeIsolated`/`Task { @MainActor }`), và `Config.load()` nay phủ các key đã lưu lên một
default thay vì fail toàn bộ decode khi thiếu một field. Cho tới khi tier hiện đại chạy trên phần cứng,
nó là code đã viết, không phải một tính năng chạy được.

> Trang diagram: **"iOS tiered strategy"**.

![Chiến lược phân tầng iOS: dùng API CoreLocation nào theo deployment target, qua iOS 18+, iOS 17, và iOS 16.4 đến 16.x](../diagrams/exports/ios-tiered-strategy.png)

## Những gì cố ý không có trong kiến trúc

- **Không launch app khi có event.** Các giới hạn background-activity-launch của Android khiến
  việc đó không đáng tin, và OEM ROM khiến nó khó lường. Thay vào đó là headless task.
- **Không có mẹo keep-alive.** Không lạm dụng heartbeat để ngăn suspend.
- **Không có UI.** Thư viện phát `providerchange`; app tự quyết có hiển thị alert hay không.
- **Không có vendor service.** Không demo server, không hosted token endpoint.

Lý do cho từng mục nằm trong `parity.md`.
