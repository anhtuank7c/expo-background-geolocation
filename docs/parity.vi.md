# Mức độ tương đương tính năng

> [English](parity.md) và **Tiếng Việt**. Bản tiếng Anh là bản chính; bản này là bản dịch thứ cấp.

Mọi config option mà SDK thương mại được dự án này thay thế quảng bá, kèm một kết luận.
Trích từ chính `Config.d.ts` của nó (v5.9.1, 81 option), không phải từ tài liệu tiếp thị.

| Chú giải | Ý nghĩa |
|---|---|
| Xong | đã hiện thực trong repo này |
| Dễ | API mở có sẵn, chỉ vài dòng, gom lại làm chung |
| Đang làm | API mở có sẵn, nhưng là việc thật sự |
| Không làm | cố ý **không** hiện thực, lý do ở dưới |
| Không áp dụng | gắn với nhà cung cấp |

**Tổng: Xong 44, Dễ 0, Đang làm 4, Không làm 11, Không áp dụng 22 (sub-key của notification, alias đã deprecated, gắn với nhà cung cấp)**

Không có gì trong nhóm "Dễ" hay "Đang làm" cần tới binary độc quyền. Thứ mà SDK thương mại thực sự bán là
cả một thập kỷ tinh chỉnh ở mức thiết bị, không phải một thuật toán.

---

## Định vị so với `expo-location/next`

Các bảng trong tài liệu này nói về SDK **thương mại** mà dự án này thay thế. Nhưng kể từ Expo SDK
58 có một câu hỏi thứ hai, sát sườn hơn, mà người dùng nào cũng hỏi trước tiên: *tại sao không
dùng luôn module mới của chính Expo, `expo-location/next`?* Câu trả lời trung thực là hai thứ nằm
ở các tầng khác nhau của stack.

`expo-location/next` (**beta** tính đến SDK 58: tài liệu của chính Expo cảnh báo "API có thể thay
đổi giữa các phiên bản SDK") là một **binding nền tảng hiện đại**: lấy một fix (`getPosition`),
watch khi app đang mở (`watchPosition`), nhận fix ở background qua một task `expo-task-manager`
(`defineLocationTask` + `LocationUpdatesHandle`), một helper foreground-service cho Android
(`ensureBackgroundSessionStarted`), một provider Android cắm-thay-được
(`LocationProvider.Gms()` / `.Android()` / `.Fallback()`), cộng geocoding. Nó **không mang theo
chính sách tracking nào của riêng mình**: hành vi pin đến từ các preset `LocationProfile` thô
(`DEFAULT`, `FITNESS`, `LOW_POWER`, `AUTOMOTIVE_NAVIGATION`, ...), không phải một mô hình chuyển động.

Thư viện này là một **sản phẩm tracking** dựng trên cùng lớp API nền tảng đó: một state machine
chuyển động kèm phát hiện dừng, một odometer, một hàng đợi SQLite bền sống sót qua đường wake
không-JS, HTTP sync, và geofencing (gồm cả paging). Không thứ nào trong số đó có đối ứng ở
`expo-location/next`.

| Hạng mục | `expo-location/next` | thư viện này |
|---|---|---|
| Lấy một lần / watch ở foreground | Có `getPosition` / `watchPosition` | Có |
| Giao vị trí ở background | Có task + (Android) foreground session | Có |
| Phát hiện dừng theo chuyển động + odometer | Không (thay vào đó cung cấp *profile* nguồn) | Có |
| Geofencing / paging vô hạn | Không | Có (chưa verify trên thiết bị) |
| Hàng đợi bền trên thiết bị + HTTP sync | Không (tự lưu trữ) | Có (sync chưa chạy thật với server) |
| Nhận dạng hoạt động + bộ event phong phú | Không | Có |
| Chọn provider Android (kể cả không Play Services) | Có `LocationProvider` | Có `locationProvider` (đường framework chưa verify trên thiết bị) |
| Đường liên tục iOS | `CLLocationUpdate.liveUpdates` (17+) | `CLLocationManager` (16.x) → liveUpdates (17+, chưa verify) |
| Reverse-geocode / geocode | Có | Không |
| Bảo trì | Expo core, chạy thử rộng rãi | tiền-1.0, phần lớn chưa verify trên thiết bị (xem bảng trạng thái CLAUDE.md) |

> **Hai hạng mục roadmap của thư viện này đã có sẵn trong nền tảng.** `expo-location/next` được
> xây trên `CLLocationUpdate.liveUpdates` (roadmap iOS **#1** của thư viện này) và ship một
> `LocationProvider` Android không-Play-Services (roadmap **#5**, "hoãn lại"). Đó là xác nhận độc
> lập rằng cả hai hướng đi đều đúng, và là một bản tham chiếu được bảo trì để đọc thay vì tự nghĩ
> ra. Nó **không** khiến thư viện này trở nên thừa: `liveUpdates` là *cơ chế* lấy fix liên tục,
> không phải *tầng chính sách* phát hiện dừng / geofence / hàng đợi / sync mà dự án này sinh ra để
> cung cấp. Hình hài dài hạn sạch sẽ là tầng chính sách của thư viện này đặt trên `liveUpdates` ở
> nơi khả dụng, đúng như ghi chú tier iOS bên dưới mô tả.

> **Chọn provider (roadmap #5), nay đã hiện thực, khớp với `expo-location/next`.** Option config
> `locationProvider: 'auto' | 'gms' | 'android'` (chỉ Android, mặc định `'auto'`) chọn nguồn cho
> cập nhật liên tục và single fix. `'auto'` dùng FusedLocationProvider của Google Play Services khi
> có và lùi về framework `LocationManager` khi không, cùng mặc định với `Fallback([Gms, Android])`
> của `expo-location/next`; `'gms'` ép Play Services; `'android'` ép framework để tracking chạy trên
> thiết bị không-GMS. Như `expo-location/next`, `play-services-location` vẫn là dependency
> `implementation` thường, nên lựa chọn là **runtime**, không phải binary không-GMS. Phần chọn
> (`LocationProvider.choose`) là hàm thuần, có test JVM; đường framework `LocationManager` biên dịch
> và test đơn vị pass, nhưng **chưa verify trên thiết bị**. Một giới hạn trung thực: **nhận dạng hoạt
> động và geofencing vẫn chỉ-Play-Services** (không có tương đương framework), nên trên thiết bị
> thực sự không-GMS, backstop hoạt động và wake bằng geofence không khả dụng. Giao liên tục vẫn
> chạy, nhưng wake đứng-yên→chuyển-động suy giảm (`TODO(gms-free-geofence)`).

**Quy tắc chung.** Nếu app cần *"người dùng đang ở đâu lúc này / stream khi app đang mở / thỉnh
thoảng lấy fix ở background,"* hãy chọn `expo-location/next`: nó nhẹ hơn và bám theo nền tảng.
Nếu app cần geofencing, một hàng đợi bền offline, tiết kiệm pin theo chuyển động, một odometer,
hoặc sync lên server sống sót qua process death, thì đó là việc của thư viện này và
`expo-location/next` không làm.

### Ba bên: SDK thương mại vs. nền tảng vs. dự án này

Nhìn rộng ra cả ba lựa chọn mà người dùng cân nhắc (SDK thương mại mà dự án này hiện thực lại,
module của chính Expo, và dự án này), chúng là ba *loại* khác nhau:

| | Thực chất là gì |
|---|---|
| **Transistorsoft `react-native-background-geolocation`** | **SDK dẫn đầu thị trường thương mại**: một SDK tracking trả phí, độc quyền, đã kiểm nghiệm thực chiến. Chính là sản phẩm mà dự án này hiện thực lại. |
| **`expo-location/next`** | **Binding nền tảng hiện đại, miễn phí** của Expo (beta). Một lớp bọc mỏng, đúng đắn trên CoreLocation / FusedLocation. Không phải sản phẩm tracking. |
| **dự án này** | Một **bản hiện thực lại từ đầu, MIT, miễn phí** của nhóm tính năng thương mại (cùng phạm vi tính năng, không có binary độc quyền) nhưng tiền-1.0 và phần lớn chưa verify trên thiết bị. |

| Hạng mục | Transistorsoft RNBG | `expo-location/next` | dự án này |
|---|---|---|---|
| Chi phí | **Trả phí**: license cho release build trên **cả hai** nền tảng (debug miễn phí + trial 30 ngày) | Miễn phí (một phần của `expo-location`) | Miễn phí (MIT) |
| Mã nguồn | Độc quyền: binary native đóng | Mở (Expo core) | Mở (MIT) |
| Tầng trong stack | Sản phẩm tracking đầy đủ | Binding nền tảng | Sản phẩm tracking đầy đủ |
| Phát hiện dừng theo chuyển động + odometer | Có (điểm bán chính) | Không (chỉ *profile* nguồn thô) | Có (chưa verify trên iOS) |
| Geofencing + paging vô hạn | Có (lý do chính người ta trả tiền) | Không | Có (chưa verify trên thiết bị) |
| Hàng đợi SQLite bền + HTTP sync | Có | Không (tự lưu trữ) | Có (sync chưa chạy thật với server) |
| Nhận dạng hoạt động | Có | Không | Có |
| Phục hồi sau OS-terminate / boot | Có (thế mạnh khó giành được) | Có (relaunch dựa trên task) | Một phần, đã dựng khung nhưng chưa verify trên thiết bị. Boot (`startOnBoot`) + memory-kill (`START_STICKY`) của Android đã có; relaunch iOS đã nối dây ở mọi tier (Legacy + rebuild `liveUpdates` 17/18 kèm `CLServiceSession`) |
| Sống sót sau **user** force-quit | Có | Không | Không, **ngoài phạm vi** (cố ý; iOS sẽ cần `CLLocationPushServiceExtension` + server) |
| Chiến lược native iOS | độc quyền, tinh chỉnh cả thập kỷ | `CLLocationUpdate.liveUpdates` (17+) | chia tier → `liveUpdates` (17+, chưa verify) |
| Độ chín | nhiều năm trong production, kiểm nghiệm trên OEM, có hỗ trợ trả phí | beta, Expo bảo trì | tiền-1.0, phần lớn chưa verify trên thiết bị (iOS chưa bao giờ chạy trên iPhone thật) |

**Điều thực sự tạo khác biệt.** Hào của RNBG không phải thuật toán, mà là cả thập kỷ tinh chỉnh ở
mức thiết bị, kiểm nghiệm thực chiến trên OEM, sống sót terminate/boot, và hỗ trợ trả phí (đúng như
"cả một thập kỷ tinh chỉnh ở mức thiết bị, không phải một thuật toán" mà tài liệu này mở đầu).
`expo-location/next` theo triết lý ngược lại: làm ít hơn, nhưng làm đúng nền tảng và miễn phí, để lại
tầng chính sách tracking cho bạn, và nó đã ship sẵn hai hạng mục từ roadmap của dự án này
(`liveUpdates` #1, provider không-GMS #5), nên dự án này xem nó là sự xác nhận, không phải đối thủ. Dự
án này nằm giữa: phạm vi tính năng của RNBG, mở và miễn phí, trên cùng lớp API nền tảng mở mà
`expo-location/next` dùng, nhưng chưa được chứng minh trên phần cứng, nhất là iOS.

**Nên chọn cái nào.**
- **Ship sản phẩm ngay, tracking không được fail trên các OEM giá rẻ/Trung Quốc, có ngân sách mua
  license → RNBG.** Nó là lựa chọn an toàn chính vì phần tinh chỉnh và hỗ trợ bạn trả tiền để có.
- **Cần "người dùng đang ở đâu lúc này / stream khi app đang mở / thỉnh thoảng lấy fix ở background,"
  muốn miễn phí + Expo-native + được bảo trì, sẵn sàng tự viết lưu trữ và chính sách →
  `expo-location/next`.**
- **Muốn bộ tính năng của RNBG, mã nguồn mở và miễn phí, và sẵn sàng tự lo verify trên thiết bị (hoặc
  chờ) → dự án này**, với điều kiện hiểu rõ rằng nó tiền-1.0 và độ tin cậy mà RNBG bán thì chưa được
  chứng minh ở đây.

Nói thẳng: RNBG là sản phẩm, `expo-location/next` là nền tảng, còn dự án này là bản hiện thực lại mã
nguồn mở, đặt cược rằng nền tảng đã bắt kịp đủ để khiến binary độc quyền trở nên không cần thiết: một
canh bạc *hợp lý* nhưng **chưa được chứng minh trên thiết bị**.

---

## Geolocation

| Option | Trạng thái | Ghi chú |
|---|---|---|
| `desiredAccuracy` | Xong | Map sang `Priority` / `kCLLocationAccuracy*` |
| `distanceFilter` | Xong | |
| `stationaryRadius` | Xong | Cảnh báo nếu dưới 25m; bị clamp về `maximumRegionMonitoringDistance` trên iOS |
| `locationTimeout` | Xong | Timeout mặc định cho `getCurrentPosition()` khi lời gọi không truyền (ms). Mặc định được giải quyết ở controller, không phải façade. Cả hai nền tảng |
| `disableElasticity` | Xong | `elasticityMultiplier: 0` |
| `elasticityMultiplier` | Xong | Xem `state-machine.md` để biết đường cong |
| `desiredOdometerAccuracy` | Xong | Cổng độ chính xác riêng cho odometer; fix tệ hơn ngưỡng này không cộng vào odometer. 0 là tắt. Cả hai nền tảng (twin) |
| `locationUpdateInterval` | Xong | Interval yêu cầu tường minh (ms); 0 thì suy ra từ `desiredAccuracy`. Giải quyết ở getter `locationIntervalMs`. Cả hai nền tảng (iOS chỉ dùng cho nhịp tick) |
| `fastestLocationUpdateInterval` | Xong | Chỉ Android: `LocationRequest.setMinUpdateIntervalMillis`; 0 thì dùng `interval / 2` |
| `deferTime` | Đang làm | Android, giao hàng theo lô qua FusedLocationProvider |
| `allowIdenticalLocations` | Xong | Mặc định false loại một fix trùng vị trí với fix trước khỏi bản ghi (phát hiện dừng vẫn thấy nó). Cả hai nền tảng (twin) |
| `speedJumpFilter` | Xong | Bảo vệ odometer: loại một đoạn có tốc độ suy ra (khoảng cách/thời gian) vượt ngưỡng m/s này, nên một fix cũ/cache không thể thổi phồng odometer. Mặc định 300, 0 là tắt. Cả hai nền tảng (twin) |
| `enableTimestampMeta` | Xong | Thêm block `timestampMeta` ({ time, systemTime } tính bằng ms) vào mọi payload location. Ở serializer nên cả bản ghi phát ra lẫn upload đều có. Cả hai nền tảng |
| `useSignificantChangesOnly` | Đang làm | iOS; đường SLC đã có nhưng nâng thành chế độ tracking chính là việc thực sự (một mode, không phải flag) |
| `pausesLocationUpdatesAutomatically` | Xong | Mặc định false: state machine làm việc này tốt hơn |
| `showsBackgroundLocationIndicator` | Xong | Chỉ iOS: đặt property `CLLocationManager` khi `startUpdates`. Không áp dụng trên Android (không có field) |
| `activityType` | Xong | Gợi ý `CLActivityType` của iOS (tier Legacy); ánh xạ sang `CLLocationUpdate.LiveConfiguration` ở tier iOS 17+ |

> **Các tier iOS (xem `architecture.md` → "iOS: nền tảng giờ đã làm một phần công việc của chúng ta").**
> Việc theo dõi trên iOS chia tier theo phiên bản. Trên **16.4-16.x** mọi thứ ở trên chạy bằng
> `CLLocationManager` + `CLCircularRegion`, đúng như bảng ghi. Trên **iOS 17+** đường liên tục là
> `CLLocationUpdate.liveUpdates` và region là `CLMonitor`, làm dịch chuyển một số ngữ nghĩa: nền tảng
> sở hữu pause/resume (nên `pausesLocationUpdatesAutomatically` và phát hiện dừng bằng phần mềm nhường
> cho nó), `useSignificantChangesOnly` là backstop no-op (liveUpdates tự relaunch app), và hàng rào
> đứng yên `stationaryRadius` được thay bằng cơ chế phát hiện đứng yên của chính nền tảng. **Tier này
> đã viết và compile nhưng CHƯA xác minh trên thiết bị**: đừng đọc các dấu "Xong"/"Dễ" của nó là đã xác nhận
> trên thiết bị iOS 17+.
>
> `expo-location/next` của chính Expo (SDK 58) được xây trên cùng stack `liveUpdates` +
> `CLBackgroundActivitySession`, điều này xác nhận tier, nhưng nó **bỏ qua**
> `CLLocationUpdate.isStationary` và nhường hoàn toàn pause/resume cho OS, bởi một binding mỏng
> không có state machine, odometer hay `motionchange` nào để nạp vào. `LiveUpdatesDriver` của chúng
> ta đọc `isStationary` và định tuyến qua `onPlatformStationary` nên việc hạ cấp, đoạn odometer và
> row kiểm toán wake đều sống sót: chỗ duy nhất tier này cố ý làm *nhiều hơn* `expo-location/next`.
> Xem `architecture.md` → "iOS: nền tảng giờ đã làm một phần công việc của chúng ta" để biết bản đối
> chiếu đầy đủ (gồm cả lưu ý `CLServiceSession(.always)` phải khởi động ở foreground mà code của họ
> không bảo vệ).

## Motion / phát hiện dừng

| Option | Trạng thái | Ghi chú |
|---|---|---|
| `isMoving` | Xong | Trạng thái khởi đầu: `true` (mặc định) stream tới khi stop-detection lắng; `false` arm stationary geofence ngay ở fix hợp lệ đầu tiên (first-fix-rồi-arm trong `start()`/`onLocation`, cả hai twin). Có test JVM. Lớp quyết định đã verify; đường geofence nó arm thì CHƯA verify trên thiết bị |
| `stopTimeout` | Xong | |
| `stopDetectionDelay` | Xong | |
| `disableStopDetection` | Xong | |
| `stopOnStationary` | Xong | Khi đứng yên thì kết thúc cả phiên (qua effect `RequestStop` → `stop()` của host) thay vì gắn geofence. Cả hai nền tảng (twin) |
| `stopAfterElapsedMinutes` | Xong | Kết thúc phiên sau N phút kể từ khi bắt đầu, kiểm tra ở mỗi tick. Đồng hồ trong bộ nhớ (reset khi tiến trình khởi động lại). Cả hai nền tảng (twin) |
| `motionTriggerDelay` | Xong | Debounce (ms) trước khi một wake trigger tự động engage moving; một `still` đủ tin cậy sẽ hủy nó. Chuyển trạng thái trễ có thể hủy ở cả hai twin, xác nhận trên tick nội bộ (nên độ phân giải thô, ~khoảng tick). Có test JVM |
| `triggerActivities` | Xong | Khi được đặt, chỉ các loại hoạt động này mới đánh thức theo dõi khỏi trạng thái đứng yên; rỗng = bất kỳ. Cả hai nền tảng (twin) |
| `activityRecognitionInterval` | Xong | |
| `minimumActivityRecognitionConfidence` | Xong | `minimumActivityConfidence` |
| `disableMotionActivityUpdates` | Xong | |
| `preventSuspend` | Không làm | Xem **Anti-goals** |

## Geofencing

| Option | Trạng thái | Ghi chú |
|---|---|---|
| Infinite geofencing (paging) | Xong | Đã làm: giám sát N cái gần nhất + một proximity fence, re-page khi ra khỏi nó, phát `geofenceschange`. Xem bên dưới. Chưa kiểm thử trên thiết bị |
| `geofenceProximityRadius` | Đang làm | Không phải knob của người dùng ở đây: bán kính proximity được tính tự động (xem bên dưới). Có thể expose sau dưới dạng override tường minh |
| `geofenceInitialTriggerEntry` | Xong | Chỉ Android: `GeofencingRequest.setInitialTrigger`; mặc định true. iOS không có tương đương cho region monitoring |
| `geofenceModeHighAccuracy` | Đang làm | Cập nhật vị trí tần suất thấp khi đang ở chế độ chỉ geofence |

### Infinite geofencing: paging (đã làm)

Điểm khác biệt lớn nhất. SDK thương mại cho phép app đăng ký hàng nghìn geofence trong khi nền tảng
giới hạn số region giám sát đồng thời ở **20 (iOS)** và **100 (Android)**.

Những gì đã có (`GeofencePager`, một lớp quyết định thuần, là cặp song sinh, + phần ghép vào controller):

1. mọi geofence sống trong SQLite, không giới hạn;
2. **N cái gần nhất** so với vị trí hiện tại được giám sát (N = cap − 2, chừa một slot cho stationary
   fence và một cho proximity fence): 18 trên iOS, 98 trên Android;
3. một **proximity fence** bao trọn tập đó. Bán kính của nó vươn tới **mép gần của geofence _chưa
   giám sát_ gần nhất** (sàn ở `MIN_PROXIMITY_RADIUS_M`), nên thiết bị không thể chạm tới một geofence
   chưa giám sát mà không cắt qua proximity fence trước, một đảm bảo mạnh hơn `geofenceProximityRadius`
   cố định của SDK thương mại, đó là lý do knob đó không được expose (bán kính được tính, không cấu hình);
4. ra khỏi proximity fence sẽ re-page (tính lại N cái gần nhất) và phát `geofenceschange` kèm phần tách
   `on`/`off`. Việc re-page chạy natively không cần JS (invariant #4); tập id đang giám sát được lưu bền
   để phần diff sống sót qua process death.

Lớp quyết định paging **đã có unit test** (`GeofencePagerTest`). Phần **ghép nối** (đăng ký, re-page khi
ra khỏi proximity, `geofenceschange`) đã verify biên dịch nhưng **chưa chạy thử trên thiết bị**. Như phần
còn lại của đường geofence/wake, nó nhạy cảm với OEM và độ trễ (sự kiện region trên iOS trễ 3-5 phút).
Đừng mô tả paging đầu-cuối là đã chạy cho đến khi một bài đi bộ ra khỏi fence với ~500 geofence được chạy
trên phần cứng thật.

## HTTP và lưu trữ

| Option | Trạng thái | Ghi chú |
|---|---|---|
| `url`, `method`, `headers`, `params` | Xong | |
| `httpRootProperty` | Xong | |
| `extras` | Xong | Extras mức config được merge dưới extras của mỗi location (bản ghi thắng khi trùng key), ở serializer. Xuất hiện trong payload phát ra + upload. Cả hai nền tảng |
| `autoSync`, `autoSyncThreshold` | Xong | |
| `batchSync`, `maxBatchSize` | Xong | |
| `httpTimeout` | Xong | Timeout mỗi request (ms); 0 giữ mặc định có sẵn. Android connect/read timeout, iOS `URLRequest.timeoutInterval`. Cả hai nền tảng (đường sync chưa chạy thật với server) |
| `maxDaysToPersist`, `maxRecordsToPersist` | Xong | `prune()` |
| `persistMode` | Xong | ALL(2)/LOCATION(1)/GEOFENCE(0)/NONE(-1). `Config.shouldPersist` thuần kiểm soát bốn điểm auto-insert ở mỗi controller; sự kiện vẫn luôn phát, và các insert API tường minh bỏ qua nó. Cả hai nền tảng (twin), có unit test |
| `disableAutoSyncOnCellular` | Xong | Chỉ WiFi/unmetered. Android ràng buộc WorkManager `NetworkType.UNMETERED`; iOS `URLRequest.allowsCellularAccess`. Cả hai nền tảng (đường sync chưa chạy thật với server) |
| `disableProviderChangeRecord` | Xong | Thỏa mãn theo thiết kế: ta không bao giờ lưu bản ghi `providerchange` (chỉ phát event), nên không có gì để tắt. Chấp nhận trong TS để tương thích config; inert ở native |
| `locationsOrderDirection` | Xong | `SQLQuery.order` |
| Tag kiểm toán `Location.event` | Xong | Các row được gắn tag `motionchange` / `activitychange` / `geofence` và lưu ở native, nên một trace nền (gồm cả kênh nào đã đánh thức thiết bị đứng yên) có thể kiểm toán mà không cần JS listener |
| `locationTemplate` | Xong | Thay thế `{dotted.path}` (engine thuần `LocationTemplate`, có test JVM, cặp song sinh). Reshape mỗi location **chỉ trong body HTTP**: row đã lưu và event `location` giữ nguyên dạng chuẩn (khác biệt cố ý; xem ghi chú). Template lỗi sẽ fallback về dạng chuẩn. Đường sync chưa chạy thử với server |
| `geofenceTemplate` | Xong | Cùng engine, chọn cho các row có `event` là `geofence`. Cùng lưu ý sync chưa chạy thử |
| `authorization` | Đang làm | Gắn header **đã xong**: `accessToken` gửi dạng `Authorization: <scheme> <token>` trên mọi upload (cả hai nền tảng; `headers` tường minh thắng). Lớp quyết định thuần (hết hạn, scheme header, thay thế refresh-body, trích token) đã làm và có test JVM (`Authorization`, cặp song sinh). **Còn lại (slice 2):** lệnh refresh HTTP thực + lưu token + retry 401. Đường sync chưa chạy thử với server |
| `transistorAuthorizationToken` | Không áp dụng | Server demo của nhà cung cấp |

> **Phạm vi template.** Khác với SDK thương mại (reshape record ở mọi nơi),
> `locationTemplate` / `geofenceTemplate` ở đây chỉ áp dụng cho **body của
> request HTTP**. Row trong SQLite và `Location` có kiểu trả về cho JS giữ nguyên
> dạng chuẩn, nên hợp đồng `Location` công khai không bao giờ bị template bẻ cong.
> Token là đường dẫn phân cấp vào payload location (`{coords.latitude}`,
> `{activity.type}`, `{timestamp}`, `{uuid}`, `{odometer}`, `{isMoving}`, ...); một
> đường dẫn không tồn tại thay bằng `null`, và nếu chuỗi sau khi thay không phải
> JSON hợp lệ thì record lặng lẽ fallback về dạng chuẩn (template lỗi không bao
> giờ làm kẹt hàng đợi upload).

## Ứng dụng / vòng đời

| Option | Trạng thái | Ghi chú |
|---|---|---|
| `stopOnTerminate` | Xong | `onTaskRemoved` |
| `startOnBoot` | Xong | `BootReceiver` |
| `enableHeadless` | Xong | Dispatcher đã hiện thực qua `AppLoaderProvider` và `HeadlessJsTaskContext` của RN; biên dịch được, chưa kiểm chứng trên thiết bị |
| `foregroundService` | Không áp dụng | Không phải tùy chọn ở đây: service *chính là* thiết kế Android |
| `heartbeatInterval` | Đang làm | Android: AlarmManager. iOS: chỉ trong giới hạn BGAppRefreshTask cho phép |
| `schedule` | Đang làm | Android: AlarmManager/JobScheduler. iOS: chỉ best-effort |
| `scheduleUseAlarmManager` | Đang làm | Đi kèm `schedule` |
| `reset` | Xong | |
| `forceReloadOnLocationChange` | Không làm | Xem **Anti-goals** |
| `forceReloadOnMotionChange` | Không làm | ″ |
| `forceReloadOnGeofence` | Không làm | ″ |
| `forceReloadOnBoot` | Không làm | ″ |
| `forceReloadOnHeartbeat` | Không làm | ″ |
| `forceReloadOnSchedule` | Không làm | ″ |

### Về `schedule`

Đáng để hiện thực, nhưng hãy ghi lại sự bất đối xứng một cách trung thực. Android có lập lịch thật:
`AlarmManager` chính xác, `JobScheduler` thì không, và đó chính là điều mà `scheduleUseAlarmManager`
lựa chọn giữa hai bên. iOS không có thứ tương đương: SDK thương mại điều khiển scheduler của nó dựa trên
pause/resume của app, các vị trí đã ghi gồm cả SLC, và background fetch, nên về bản chất nó chỉ gần đúng.
Đừng quảng bá lịch chính xác tới từng phút trên iOS.

## Quyền và UI

| Option | Trạng thái | Ghi chú |
|---|---|---|
| `locationAuthorizationRequest` | Xong | |
| `backgroundPermissionRationale` | Xong | Prominent disclosure Android (`{title, message, positiveAction, negativeAction}`) do `requestPermission()` hiển thị **trước** prompt background-location. Thay `{applicationName}` / `{backgroundPermissionOptionLabel}`; ghi cảnh báo nếu message không đạt quy tắc chữ của Play (engine thuần `Disclosure`, có test JVM). No-op trên iOS (OS tự lo prompt always). Việc hiển thị dialog CHƯA verify trên thiết bị |
| `locationAuthorizationAlert` | Không làm | Xem **Anti-goals** |
| `disableLocationAuthorizationAlert` | Không làm | ″ |
| `notification` (+ `notificationTitle`/`Text`/`Color`/`SmallIcon`/`ChannelName`/`Priority`) | Xong | Object lồng nhau; các alias phẳng đã deprecated ở thượng nguồn. `text` thêm token template động (`{odometer}`/`{distance}`/`{speed}`/`{elapsed}`, Android) là roadmap Milestone 5, gộp với `locationTemplate` |
| `notificationLargeIcon` | Xong | Chỉ Android: tên drawable/mipmap được decode thành Bitmap và gắn vào notification của FGS |

> **Live Activity / Dynamic Island (iOS) và chip "Live Updates" của Android 16 không phải lỗ hổng: chúng là
> một điểm mở rộng có tài liệu.** SDK thương mại cũng để chúng ở phía app. Thư viện giữ nguyên không-UI (xem
> **Anti-goals**): nó ship notification bắt buộc của Android (với template động ở trên) và lộ ra những gì app
> cần để tự dựng phần còn lại: các event `onLocation`/`onMotionChange` cho foreground, cộng một **tín hiệu
> native an toàn ở background** (iOS `NotificationCenter` / Android broadcast, phát ở bước lưu trữ để sống sót
> qua đường wake không có JS) cho widget phải cập nhật khi đang suspended. Xem roadmap **Milestone 5**, Tier 1-2.

## Debug và logging

| Option | Trạng thái | Ghi chú |
|---|---|---|
| `debug` | Xong | Chỉ ở config; không có hiệu ứng âm thanh, và cũng không dự định làm |
| `logLevel` | Xong | |
| `logMaxDays` | Đang làm | Đi kèm logger |
| Logger tích hợp (`getLog`, `uploadLog`, `destroyLog`) | Đang làm | Thêm một bảng SQLite cùng vài helper. Giá trị debug cao |
| `emailLog` | Không làm | Kéo `MFMailComposeViewController`/UIKit vào tầng tracking |

---

## Anti-goals

Không phải sơ suất. Mỗi thứ là một quyết định có chủ ý, và README nên nói rõ chứ không
để lại một khoảng trống im lặng.

### `preventSuspend` (iOS)

Giữ cho app không bị suspend bằng cách lạm dụng một heartbeat lặp lại. Nó đi ngược ý đồ của
nền tảng, tốn pin liên tục, và đúng là kiểu mẫu mà App Review săm soi. Một thư viện có mục tiêu
đặt ra là hành xử đúng với nền tảng thì không nên ship thứ này.

### `forceReloadOn*` (Android, 6 option)

Relaunch UI của app khi một sự kiện kích hoạt. Các hạn chế background-activity-launch của Android
hiện đại chặn hầu hết việc này, và hành vi trên các ROM OEM Trung Quốc khó lường tới mức không thể
ghi lại một cách trung thực. Headless task phục vụ đúng nhu cầu thật (phản ứng với một sự kiện mà
không cần UI) và làm việc đó trong khuôn khổ luật chơi.

### `locationAuthorizationAlert` / `disableLocationAuthorizationAlert` (iOS)

SDK dựng một alert khi dịch vụ định vị bị tắt. Một thư viện tracking không nên dựng UI: nó không thể
khớp với thiết kế, bản địa hóa hay trạng thái điều hướng của host app. Hãy phát `providerchange` và
để app tự quyết. Đây là một API nhỏ hơn và tốt hơn.

### `emailLog`

Lôi một view controller của UIKit vào một tầng vốn chạy headless. `uploadLog` lên một URL phủ được
nhu cầu chẩn đoán mà không kéo theo phụ thuộc đó.

### `transistorAuthorizationToken` và server demo

Gắn với hạ tầng được nhà cung cấp lưu trữ.

### `foregroundService` như một công tắc

Trên Android, foreground service không phải tùy chọn trong thiết kế này: nó là cơ chế giữ cho process
sống và giữ cho hạn chế background-start của nền tảng không bị áp dụng. Biến nó thành có thể bật/tắt sẽ
ship ra một cấu hình âm thầm ngừng hoạt động.

### Reverse-geocode / geocode

Một lookup tiện lợi (toạ độ ↔ địa chỉ) chẳng liên quan gì tới tracking: nó không đụng tới state machine,
hàng đợi, đường wake hay pin. SDK thương mại mà dự án này hiện thực lại cũng không có nó, nên đây không
phải một lỗ hổng parity: dấu "Có" trong bảng ba bên ở trên là của `expo-location/next`, và đó chính là
điểm mấu chốt. App nào cần geocoding nên dùng `expo-location`: miễn phí, được bảo trì tốt hơn cho đúng
việc đó, và gần như chắc chắn đã là một dependency sẵn có.

Gộp nó vào còn kéo theo những vấn đề không thuộc về thư viện này: các geocoder của nền tảng bị giới hạn
tần suất (iOS `CLGeocoder` ~1 request/phút bền vững; Android `Geocoder` phụ thuộc mạng và bị throttle) và
reverse-geocoding trên Android thường dựa vào Play Services (`Geocoder.isPresent()` có thể `false`), điều
này đi ngược trực tiếp với đường không-GMS `locationProvider: 'android'`.

Với ca dùng thực sự duy nhất (hiển thị địa chỉ dễ đọc khi đang tracking), hãy làm phía app trên event
`onLocation`, hoặc, tốt hơn cho track đã sync, **reverse-geocode phía server**: cache được, không bị giới
hạn tần suất theo thiết bị, và rẻ hơn nhiều khi ở quy mô lớn.

---

## Tương đương về method và event

SDK thương mại expose 51 native method và 16 event có thể subscribe. Repo này hiện thực toàn bộ tập
event (11 cái của họ cộng thêm `locationerror`; `boot`, `terminate`, `schedule`, `notificationaction`
gắn với các tính năng ở nhóm "Đang làm"/"Không làm") và các method còn thiếu sau:

| Method | Trạng thái |
|---|---|
| `watchPosition` / `stopWatchPosition` | stub: trả về luồng `location` thông thường |
| `startSchedule` / `stopSchedule` | đi kèm `schedule` (Đang làm) |
| `getLog` / `emailLog` / `uploadLog` / `destroyLog` | đi kèm logger (Đang làm) |
| `playSound` | Không làm: hiệu ứng âm thanh debug |
| `registerPlugin` | Không áp dụng: telemetry giấy phép của nhà cung cấp |
| `getSensors` | Xong: trả về `{ platform, accelerometer, gyroscope, magnetometer, ... }`; Android qua `SensorManager` (+ `significantMotion`), iOS qua `CMMotionManager`/`CMMotionActivityManager` (+ `motionHardware`) |
| `requestSettings` / `showSettings` | được phủ một phần bởi `openSettings(target)`: `target` có thêm `'autostart'` cho trình quản lý auto-start của OEM |
| `requestIgnoreBatteryOptimizations` | Xong: hộp thoại miễn trừ Doze một chạm (plugin `enableBatteryOptimizationExemption`) hoặc fallback mở danh sách cài đặt; chính là bản vá đánh thức thực địa trên các OEM tối ưu pin |
| `isAutoStartEnabled` | Bổ sung ngoài bộ API thương mại: đọc công tắc auto-start của OEM dưới dạng tri-state `enabled`/`disabled`/`unknown` (chỉ MIUI, qua app-op reflection); giúp onboarding xác nhận nửa còn lại của bản vá Doze thay vì đẩy người dùng vào mù |
| `insertLocation` | Xong (tối thiểu, sẽ mở rộng độ phủ field) |
| `finishHeadlessTask` | đã nối dây; no-op cho tới khi dispatcher hoàn thành |

Mọi thứ còn lại trong bề mặt của họ đều đã được hiện thực hoặc có thứ tương đương trực tiếp.
