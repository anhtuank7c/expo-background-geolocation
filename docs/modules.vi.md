# Tham chiếu module và function

> [English](modules.md) và **Tiếng Việt**. Bản tiếng Anh là bản chính; bản này là bản dịch thứ cấp.

Mọi module, thứ nó sở hữu, và thứ nó phơi ra. Các mục đánh dấu **unimplemented** là stub
kèm một marker `TODO(topic):` tại điểm gọi.

---

## TypeScript

### `src/types.ts`

Chỉ là bề mặt kiểu; không có hành vi runtime nào ngoài các enum dạng const-object.

**Enum** (object `as const`, dùng được như giá trị): `DesiredAccuracy`, `LogLevel`,
`AuthorizationStatus`, `AccuracyAuthorization`, `ActivityType`, `MotionActivityType`,
`TrackingMode`, `GeofenceAction`, `HttpMethod`, `Permission`, `MotionState`,
`LocationError`.

**Các kiểu dữ liệu**: `Coords`, `MotionActivity`, `BatteryState`, `Location`, `Geofence`,
`ProviderState`, `State`, `NotificationConfig`, `Config`, `CurrentPositionRequest`,
`WatchPositionRequest`, `SQLQuery`, `Subscription`.

**Payload sự kiện**: `MotionChangeEvent`, `ActivityChangeEvent`, `GeofenceEvent`,
`GeofencesChangeEvent`, `HttpEvent`, `ProviderChangeEvent`, `ConnectivityChangeEvent`,
`PowerSaveChangeEvent`, `EnabledChangeEvent`, `LocationErrorEvent`, và map
`BackgroundGeolocationEvents` quy định kiểu cho `addListener`.

### `src/BackgroundGeolocationModule.ts`

`requireNativeModule<...>('BackgroundGeolocation')`, khai báo như một lớp con `NativeModule`
được tham số hóa bởi event map. Chính sự tham số hóa đó khiến `addListener('location', cb)`
kiểm tra kiểu cho callback của nó.

### `src/index.ts`: facade công khai

| Nhóm | Function |
|---|---|
| Lifecycle | `ready(config)`, `setConfig(config)`, `reset(config?)`, `getState()`, `start()`, `stop()`, `startGeofences()` |
| Motion | `changePace(isMoving)` |
| Simulation | `startSimulation(route, options?)`, `stopSimulation()`, `parseGpx(xml)`, `SIMULATION_SPEED_PRESETS` |
| Geolocation | `getCurrentPosition(options?)`, `watchPosition(cb, options?)` |
| Odometer | `getOdometer()`, `setOdometer(value)`, `resetOdometer()` |
| Geofencing | `addGeofence(g)`, `addGeofences(gs)`, `removeGeofence(id)`, `removeGeofences(ids?)`, `getGeofences()`, `getGeofence(id)`, `geofenceExists(id)` |
| Persistence | `getLocations(query?)`, `getCount()`, `insertLocation(partial)`, `destroyLocation(uuid)`, `destroyLocations()`, `sync()` |
| Permissions / device | `requestPermission(permission?)`, `requestTemporaryFullAccuracy(purpose)`, `getProviderState()`, `isPowerSaveMode()`, `isIgnoringBatteryOptimizations()`, `openSettings(target?)` |
| Events | `onLocation(success, failure?)`, `onMotionChange`, `onActivityChange`, `onProviderChange`, `onGeofence`, `onGeofencesChange`, `onHttp`, `onConnectivityChange`, `onPowerSaveChange`, `onEnabledChange` |
| Headless | `registerHeadlessTask(task)` |

Hành vi đáng biết:

- `ready()` là idempotent và an toàn trong mọi lần khởi chạy, kể cả lần khởi chạy được kích
  hoạt bởi một sự kiện background. Config được lưu ở phía native; truyền `reset: true` để loại bỏ nó.
- `normalizeConfig()` ném lỗi khi `distanceFilter` âm và khi `url` không tuyệt đối,
  và cảnh báo khi `stationaryRadius < 25`.
- `watchPosition()` đăng ký listener *trước* khi gọi native, nên không fix nào bị bỏ lỡ
  giữa hai bước đó, và gỡ nó xuống nếu lời gọi native bị reject.
- `onLocation(success, failure)` subscribe cả `location` lẫn `locationerror` và
  trả về một `Subscription` duy nhất gỡ bỏ cả hai.
- `registerHeadlessTask()` bọc task sao cho `finishHeadlessTask(taskId)` chạy trong một khối
  `finally`: một task ném lỗi vẫn giải phóng slot task native. Là no-op trên iOS.
- `startSimulation(route, options?)` là **công cụ hỗ trợ test**: nó bắt đầu tracking và phát
  lại `route` (2+ điểm `{latitude, longitude}`) dưới dạng các fix tổng hợp qua đúng pipeline
  thật: state machine chuyển động, odometer, elastic filter, lưu SQLite và HTTP sync đều chạy
  như với GPS thật, nên có thể chạy thử một tuyến đường mà không cần di chuyển. `options`:
  `speed` (m/s, mặc định 8), `interval` (ms giữa các fix, mặc định 1000), `loop` (mặc định
  false), `accuracy` (m, mặc định 5). Để chọn phương thức di chuyển, truyền `speed` từ
  `SIMULATION_SPEED_PRESETS` (walk / run / cycle / motorbike / car / horse), nhờ đó cùng một
  tuyến có thể phát lại ở nhiều tốc độ. Để phát lại một track đã ghi theo đúng nhịp tốc độ thay
  đổi của nó thay vì tốc độ cố định, đặt `useRecordedTime: true`. Nó chỉ có tác dụng khi mọi điểm
  đều có `timestamp` (ví dụ kết quả `parseGpx` từ GPX có thẻ `<time>`), nếu không sẽ quay về
  dùng `speed`; `timeScale` (mặc định 1) phát nhanh hơn (ví dụ 10 = gấp mười lần thời gian thực).
  Mỗi `Location` phát ra và mỗi dòng được lưu/sync đều mang
  `mock: true`, để dữ liệu mô phỏng phân biệt được với dữ liệu thật. Nó **không** chạy GPS nền
  tảng, cảm biến chuyển động/hoạt động, wake geofence hay sống sót qua Doze (những thứ đó cần
  thiết bị thật di chuyển), và mọi geofence vẫn giám sát vị trí *thật* của thiết bị, không phải
  tuyến đường. Cần quyền location (nó chạy foreground service đầy đủ). `stopSimulation()` kết
  thúc phát lại và phiên tracking. Cả hai nền tảng; xem `RouteSimulator` /
  `SimulatedLocationDriver` và hình học thuần có unit test `SimulatedTrack`.
- `parseGpx(xml)` là helper không phụ thuộc thư viện ngoài, biến một tài liệu GPX thành
  `SimulationPoint[]` cho `startSimulation`, để người dùng mang tuyến đường đã ghi của riêng
  họ thay vì thư viện phải bundle sẵn các tuyến. Ưu tiên `<trkpt>`, rồi `<rtept>`, rồi `<wpt>`,
  theo thứ tự xuất hiện. Phía gọi tự đọc file (picker, asset, fetch); thư viện không đụng tới
  file I/O. Xem thao tác "Load a GPX file" trong ví dụ food-delivery.

---

## Android

### `BackgroundGeolocationModule.kt`

Façade DSL của Expo. `Name("BackgroundGeolocation")`, `Events(...)` cho 11 sự kiện,
`AsyncFunction` cho mỗi phương thức công khai, `OnCreate`/`OnDestroy` gắn và gỡ
`TrackingController.eventSink`.

Logic duy nhất không tầm thường là `requestPermission()`, vốn tuần tự hóa luồng hai bước của
Android: location foreground trước, rồi (trên API 29+ và chỉ khi foreground đã được cấp)
`ACCESS_BACKGROUND_LOCATION` trong một prompt riêng, resolve với kết quả tổng hợp.
Hỏi cả hai cùng một lúc sẽ khiến quyền background bị âm thầm bỏ qua.

### `TrackingController.kt`: orchestrator (`object`)

| Thành phần | Mục đích |
|---|---|
| `eventSink` | JS sink có thể null. Null trên wake path |
| `initialize(context)` / `requireInit(context)` | Thiết lập idempotent; khôi phục motion state và odometer; gọi `store.releaseAll()` |
| `applyConfig(patch)` / `resetConfig(patch)` / `currentConfig()` | Merge và lưu config |
| `start(trackingMode)` / `stop()` | Vòng đời phiên; khởi động/dừng service, activity updates và ticker |
| `changePace(isMoving)` | Ghi đè state thủ công |
| `onStationaryExit()` | Được gọi bởi `TransitionReceiver`; có thể khởi động service nếu process vừa mới được tạo |
| `onUserGeofence(id, transition, location)` | Lưu một bản ghi gắn nhãn geofence và phát `geofence` |
| `state()` | Map `State` trả về cho JS |
| `odometer()` / `setOdometer(value)` | Truy cập odometer |
| `requestSingleFix(timeout, persist, cb)` | Fix một lần cho `getCurrentPosition` |
| `providerState()` | Ảnh chụp quyền + provider |
| `apply(effects)` | Thực thi các `MotionStateMachine.Effect`, trái tim của lớp này |
| `emit(event, payload)` | Sink nếu có, nếu không thì `HeadlessDispatcher` khi `enableHeadless` |

Hiện thực `LocationEngine.Listener`: `onLocation`, `onLocationError`, `onActivity`.

Một ticker `Handler` 30 giây điều khiển `machine.onTick()` để stop detection kích hoạt khi các
fix ngừng đến hoàn toàn, trường hợp bình thường của một thiết bị đứng yên trong nhà.

### `MotionStateMachine.kt`: phần lõi

Thuần: không dùng API Android, có `clock` tiêm được. Xem `state-machine.md`.

| Thành phần | Mục đích |
|---|---|
| `State` | `STOPPED`, `MOVING`, `STATIONARY` |
| `Effect` | Sealed interface; 7 effect được liệt kê trong `architecture.md` |
| `Fix` | Quan sát không phụ thuộc nền tảng |
| `start()` / `stop()` / `changePace(isMoving)` | Các chuyển trạng thái |
| `onLocation(fix)` | Accuracy gate, odometer, stop detection, tái kích hoạt elasticity |
| `onStationaryExit(fix?)` | Xử lý geofence-exit với `stopDetectionDelay` |
| `onActivityChange(type, confidence)` | Thức dậy nhanh từ stationary |
| `onTick()` | Stop detection điều khiển bởi timer |
| `effectiveDistanceFilter(speed?)` | Đường cong elasticity. Public để phục vụ testing |
| `restore(state, odometer)` / `setOdometer(value)` | Nạp lại state |

### `TrackingService.kt`: foreground service

`foregroundServiceType="location"`, `START_STICKY`, `stopWithTask="false"`.

- `start(context)` / `stop(context)` / `updateNotification(context, isMoving)`
- `ACTION_STOP` từ action của notification sẽ dừng tracking
- `onTaskRemoved` tôn trọng `stopOnTerminate`
- `startForegroundCompat` bắt `ForegroundServiceStartNotAllowedException` (API 31+) và
  `SecurityException` (thiếu `FOREGROUND_SERVICE_LOCATION` trên API 34+) rồi phát
  `locationerror` thay vì chết âm thầm
- `resolveSmallIcon` lùi về dùng icon của app khi tên drawable đã cấu hình không
  resolve được: một icon resource bị thiếu sẽ ném lỗi tại thời điểm post và sẽ làm sập tracking

### `LocationEngine.kt`

Lớp bọc quanh `FusedLocationProviderClient` và activity-transition updates.

`startUpdates(config, distanceFilter, intervalMs)`, `stopUpdates()`,
`requestSingleFix(config, timeoutMs, cb)`, `startActivityUpdates(config)`,
`stopActivityUpdates()`, cùng với `hasForegroundPermission`, `hasBackgroundPermission`,
`providersEnabled`.

`setMinUpdateIntervalMillis(interval / 2)` được đặt một cách có chủ ý: thiếu nó thì fused
provider sẽ gửi các fix của app khác theo nhịp của chúng.

**Unimplemented**: `requestSingleFixLegacy`, đường `LocationManager` cho các thiết bị
không có Play Services. `TODO(gms-free)`.

Khi một route replay đang được arm (`armSimulation(spec)` / `disarmSimulation()`, do
`startSimulation` điều khiển), `startUpdates`/`stopUpdates` điều khiển một `RouteSimulator`
thay vì phần cứng, nên các fix mô phỏng đi đúng đường `onLocation`. `isSimulating` cho phép
controller gắn nhãn các fix đó.

### `RouteSimulator.kt` / `SimulatedTrack.kt`: phát lại tuyến đường (công cụ test)

`RouteSimulator` phát các fix `Location` tổng hợp trên một timer `Handler` dọc theo tuyến
đường, ở tốc độ/nhịp đặt sẵn, tùy chọn lặp; `SimulatedTrack` là phần hình học thuần có unit
test trên JVM (độ dài tích lũy từng đoạn, nội suy, hướng) đằng sau nó. Là cặp song sinh với
`SimulatedLocationDriver` / `SimulatedTrack.swift` bên iOS.

### `GeofenceEngine.kt`

Hai mục đích được giữ tách biệt: stationary fence nội bộ (`STATIONARY_ID`, chỉ exit) và
geofence của người dùng.

`setStationaryGeofence(lat, lon, radius)`, `clearStationaryGeofence()`,
`syncUserGeofences(records)`, `removeUserGeofences(ids)`, `removeAll()`.

**Unimplemented**: paging vượt quá `MAX_OS_GEOFENCES` (100). `TODO(paging)`.

### `LocationStore.kt`: SQLite

Hai bảng: `locations` (có một cột `locked` cho ngữ nghĩa claim) và `geofences`.

Locations: `insert`, `count`, `query(start, end, limit, descending)`, `claimBatch(limit)`,
`release(uuids)`, `releaseAll()`, `delete(uuids)`, `deleteAll()`, `prune(config)`.
Geofences: `upsertGeofences`, `geofences()`, `geofence(id)`, `removeGeofences(ids)`.

`prune` thực thi `maxDaysToPersist` và `maxRecordsToPersist`; gọi nó sau mỗi lần insert.

### `SyncWorker.kt`

`CoroutineWorker` được đưa vào hàng đợi như unique work với `APPEND_OR_REPLACE` và một
ràng buộc `NetworkType.CONNECTED`. Lặp `claimBatch` → POST → delete/release cho đến khi
queue cạn, trả về `Result.retry()` khi gặp lỗi tạm thời để WorkManager lùi lại (back off).
`MAX_SINGLE_UPLOADS_PER_RUN` giới hạn một lần chạy khi `batchSync` tắt.

### `TransitionReceiver.kt`

Một receiver cho geofence và activity transition; wake path. Điều phối
stationary fence đến `onStationaryExit()` và mọi thứ khác đến `onUserGeofence()`.

Với activity transition, nó chỉ lấy sự kiện `ACTIVITY_TRANSITION_ENTER` cuối cùng và
báo confidence 100, bởi transition API không mang theo giá trị confidence: một
transition đã kích hoạt *chính là* tín hiệu độ-tin-cậy-cao của hệ thống, và một EXIT-từ-STILL
cộng với một ENTER-tới-WALKING đến cùng lúc và nếu không xử lý sẽ bắn kép (double-fire).

### `BootReceiver.kt`

`BOOT_COMPLETED`, `QUICKBOOT_POWERON`, `MY_PACKAGE_REPLACED`. Tôn trọng `startOnBoot`. Nếu
thiếu `ACCESS_BACKGROUND_LOCATION` thì nó chỉ khôi phục geofence monitoring và để
tracking đầy đủ cho lần khởi chạy app tiếp theo, bởi một boot receiver chạy trong background.

### `HeadlessDispatcher.kt`: **đã hiện thực, chưa kiểm chứng trên thiết bị**

`dispatch(context, event, payload)` khởi động React runtime của app mà không cần Activity thông
qua `AppLoaderProvider` của expo-modules-core (loader `react-native-headless`) và chạy một task JS
qua `HeadlessJsTaskContext` công khai của React Native, không dùng reflection. `finishTask(taskId)`
giải phóng slot native kể cả khi task ném lỗi (JS gọi nó trong một khối `finally`), và runtime bị
dọn dẹp khi rảnh. Các bản ghi được lưu trước tất cả việc này, nên không mất dữ liệu dù có task đăng
ký hay không. Cả hai rủi ro đều đã được xử lý: loader null thì chỉ ghi log, và `invalidateApp` chỉ phá
host khi không có Activity nào chiếm nó. `TODO(headless-verify)` đánh dấu phần còn lại, một lần chạy
trên thiết bị: nó biên dịch được nhưng chưa được chạy trên phần cứng.

### `Config.kt` / `Serialization.kt`

`Config` là một data class với `toJson`/`fromJson`/`merge`, được lưu như một JSON blob duy nhất,
cùng các thuộc tính mở rộng trên `Context` cho `isEnabled`, `trackingMode`, `motionState`, `odometer`.

`Serialization` chuyển đổi qua lại giữa các kiểu Android, JSON và các `Map` phẳng mà Expo
marshal, và bọc `Location.distanceBetween`.

---

## iOS

### `BackgroundGeolocationModule.swift`

Bản sao của façade Kotlin. Một khác biệt về hành vi: `requestPermission` resolve với
authorization *hiện tại* thay vì đợi callback của delegate, bởi iOS không
prompt lại một khi người dùng đã trả lời và việc đợi sẽ gây deadlock. Các app quan sát
quá trình chuyển trạng thái qua `providerchange`.

### `TrackingController.swift`: orchestrator (`shared`)

Cùng bề mặt với controller Kotlin, cộng thêm:

- `initializeIfNeeded()` bật battery monitoring và, khi `Config.isEnabled` và state đã
  khôi phục không phải `.stopped`, gọi `resumeAfterRelaunch()`
- `resumeAfterRelaunch()` khởi động lại đúng cơ chế cho state đã khôi phục. Đây là
  thứ khiến một lần relaunch background của CoreLocation trở nên hữu ích
- `handleUserGeofence(id, action)` lấy một fix đơn lẻ để gắn vào sự kiện geofence,
  bởi các region callback không mang theo location
- `syncNow(completion:)` bọc `SyncService`

Hiện thực `LocationEngine.Listener`: `onLocation`, `onLocationError`, `onActivity`,
`onRegionExit`, `onRegionEnter`, `onAuthorizationChange`.

### `MotionStateMachine.swift`

Bản sinh đôi của file Kotlin. Cùng states, effects, methods và đường cong. **Đổi cả hai cùng lúc.**

`Fix.init(from: CLLocation)` chuẩn hóa các giá trị sentinel `-1` của CoreLocation cho speed,
course và vertical accuracy thành `nil`; nếu để nguyên chúng đi qua thì sẽ bị đọc thành
chuyển động ngược.

### `LocationEngine.swift`

Một `CLLocationManager` cho mọi thứ: nhiều instance trong cùng một process sẽ chia sẻ
authorization và tranh nhau `allowsBackgroundLocationUpdates`.

`startUpdates(config, distanceFilter)`, `stopUpdates()`,
`startSignificantChangeMonitoring()`, `stopSignificantChangeMonitoring()`,
`requestSingleFix(timeout, completion)`, `startActivityUpdates(config)`,
`stopActivityUpdates()`, `requestAuthorization(always:)`,
`requestTemporaryFullAccuracy(purposeKey:completion:)`.

Hai guard đáng giữ: `allowsBackgroundLocationUpdates` chỉ được đặt khi `Always` đã
được cấp *và* `Bundle.backgroundModesIncludeLocation` là true (đặt nó mà không có
background mode sẽ raise lỗi), và nó được xóa khi `stopUpdates()` để iOS ngừng dành riêng
background execution và ngừng hiển thị indicator.

`requestAuthorization(always:)` cố ý không nhảy thẳng lên `Always` từ
`notDetermined` khi chưa có bối cảnh: prompt nâng cấp từ WhenInUse→Always chỉ có thể trình
ra một lần duy nhất cho mỗi lần cài đặt.

### `SimulatedLocationDriver.swift` / `SimulatedTrack.swift`: phát lại tuyến đường (công cụ test)

`SimulatedLocationDriver` là một `LocationDriver` phát các fix `CLLocation` tổng hợp trên một
`Timer` dọc tuyến đường (tốc độ/nhịp/lặp); `startSimulation` hoán nó vào thay driver thật, nên
các fix đi đúng đường `ingest`. `SimulatedTrack` là phần hình học thuần, song sinh với
`SimulatedTrack.kt`. Controller gắn nhãn các fix này qua `isSimulating`
(`locationDriver is SimulatedLocationDriver`).

### `GeofenceEngine.swift`

`setStationaryRegion`, `clearStationaryRegion`, `sync(records)`, `remove(identifiers:)`,
`removeAll()`. Bán kính được kẹp (clamp) về `maximumRegionMonitoringDistance` để config được
báo cáo vẫn trung thực.

**Unimplemented**: paging vượt quá 20 region; các geofence vượt giới hạn bị ghi log và không hoạt động.
`TODO(paging)`.

### `LocationStore.swift`

`sqlite3` thô, mở với `SQLITE_OPEN_FULLMUTEX`, mọi truy cập được tuần tự hóa trên một
`DispatchQueue`. Cùng hình dạng bảng và ngữ nghĩa claim như Android.

### `SyncService.swift`

Upload bằng `URLSession` được bọc trong một assertion `beginBackgroundTask` (~30s), đệ quy qua
các batch. Thất bại không được retry theo timer; location được ghi tiếp theo sẽ kích hoạt lần
thử tiếp theo.

**Deferred**: `URLSessionConfiguration.background` cho các backlog phải sống sót qua
suspension. `TODO(background-session)`.

### `BackgroundGeolocationAppDelegate.swift`

`ExpoAppDelegateSubscriber` được đăng ký qua `expo-module.config.json`. Trong
`didFinishLaunchingWithOptions`, nếu `launchOptions[.location]` có mặt (tức app
được khởi chạy *vì* một sự kiện location) hoặc `Config.isEnabled`, nó dựng controller
lên ngay lập tức thay vì đợi JS bundle. Thiếu điều này, một lần relaunch background
có thể làm mất sự kiện đã gây ra nó.

### `Config.swift` / `Serialization.swift`

`Config` là `Codable`, được lưu vào UserDefaults, với `merged(with:)` cho các patch một phần
và các accessor static cho `isEnabled`, `trackingMode`, `motionState`, `odometer`.
`AnyCodable` bọc `params` để JSON tùy ý round-trip được.

---

## Config plugin (`plugin/src/`)

### `index.ts`

`createRunOncePlugin` kết hợp hai plugin nền tảng. Props:
`locationAlwaysAndWhenInUsePermission`, `locationWhenInUsePermission`, `motionPermission`,
`temporaryFullAccuracyPurposeKey`, `temporaryFullAccuracyPermission`,
`enableBackgroundLocation`, `enableActivityRecognition`, `enableStartOnBoot`.

### `withIos.ts`

Thêm `location` và `fetch` vào `UIBackgroundModes` và ghi các key usage-description.
Hai thứ mang tính quyết định: thiếu `UIBackgroundModes: location`,
`allowsBackgroundLocationUpdates` sẽ raise lỗi lúc runtime; thiếu
`NSLocationAlwaysAndWhenInUseUsageDescription`, iOS âm thầm từ chối hiển thị prompt Always
và authorization không bao giờ nâng cấp vượt qua WhenInUse.

### `withAndroid.ts`

Khai báo tập quyền và đưa `TrackingService` lên app manifest.
Các quyền bị opt-out được phát ra với `tools:node="remove"`, bởi một quyền mà một
dependency đã khai báo thì không thể un-declare bằng cách khác.

---

## Các điểm nối test (test seams)

| Điểm nối | Cách |
|---|---|
| `MotionStateMachine` | Tiêm `clock`; assert trên các `Effect` được trả về. Không cần thiết bị |
| `Config` merge | Round-trip `merge`/`merged(with:)` |
| Ngữ nghĩa claim của `LocationStore` | Claim, kill, `releaseAll`, re-claim |
| `Serialization` | Round-trip Record → map → JSON |
| Facade TypeScript | Các trường hợp throw/warn của `normalizeConfig` |
