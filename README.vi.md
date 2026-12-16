# expo-background-geolocation

> [English](README.md) và **Tiếng Việt**. Bản tiếng Anh là bản chính; bản này là bản dịch thứ cấp.

Theo dõi vị trí nền (background location) tiết kiệm pin cho Expo, xây trên **Expo Modules**
(Kotlin + Swift, không dùng TurboModule codegen). Giấy phép MIT, không phụ thuộc binary độc quyền nào.

Tài liệu và demo: **[anhtuank7c.github.io/expo-background-geolocation](https://anhtuank7c.github.io/expo-background-geolocation/)**

## Demo

<table>
<tr>
<td width="33%" align="center">
<img src="docs/demo/live-tracking.gif" alt="Bản đồ trực tiếp bám theo điểm tài xế khi di chuyển, để lại vệt đường" width="260" /><br/>
<sub>Theo dõi trực tiếp: app food-delivery điều khiển bởi trình giả lập lộ trình tích hợp sẵn.</sub>
</td>
<td width="33%" align="center">
<img src="docs/demo/simulator.gif" alt="Chọn chế độ di chuyển và bắt đầu một lộ trình trong app ví dụ" width="260" /><br/>
<sub>Chọn chế độ di chuyển hoặc nạp file GPX. Không cần đi bộ.</sub>
</td>
<td width="33%" align="center">
<img src="docs/demo/reliability.gif" alt="Chạm các nút độ tin cậy; nhật ký sự kiện ghi lại trạng thái auto-start và battery-optimization" width="260" /><br/>
<sub>Đọc trạng thái auto-start của OEM và miễn trừ Doze vào nhật ký kiểm toán.</sub>
</td>
</tr>
</table>

Các GIF này là bản ghi thật từ một thiết bị Android. Để biết chính xác cái gì đã và chưa được
kiểm chứng trên phần cứng, hãy đọc bảng trạng thái build bên dưới và
[trang trạng thái](https://anhtuank7c.github.io/expo-background-geolocation/vi/reference/status/).

## Trạng thái build: đọc phần này trước

|  | Trạng thái |
| --- | --- |
| TypeScript (`src/`, `plugin/`) | Compile sạch (`tsc`, strict) |
| Kotlin (`android/`) | Compile được (Gradle `assembleDebug`) |
| Swift (`ios/`) | Compile được (xcodebuild, Xcode 27.2) |
| Chạy trên thiết bị | Một phần. Đã kiểm chứng trên thiết bị thật Android (API 30): luồng foreground, phân phối khi chạy nền lúc di chuyển (gồm cả lần không whitelist Doze / tắt autostart), phát hiện dừng, FGS sống qua deep Doze, và, **khi có miễn trừ battery-optimization**, đường **đánh thức lúc đứng yên** cùng **băng qua ranh giới geofence** (kiểm chứng A/B). Lưu ý: *không* có miễn trừ thì đường đánh thức không kích hoạt trên OEM này (MIUI). iOS mới chỉ chạy luồng foreground trên simulator |

Lượt build đầu tiên đã xong. Trên thiết bị Android thật và trên simulator iOS, luồng foreground chạy
thông suốt: permission, `start`, một location fix, odometer, rồi hàng đợi SQLite, cùng với foreground
service của Android, và dọn dẹp khi `stop`. Trên thiết bị Android, **phân phối khi chạy nền lúc di
chuyển** cũng đã chạy, qua hai lần với app ở nền và màn hình tắt (đo bằng cách soi trực tiếp các hàng
SQLite): một lần có whitelist Doze (289 fix trong 33 phút) và một **lần thực tế không whitelist Doze,
tắt autostart MIUI** (206 fix trong 36 phút). Cả hai lần, tiến trình đều không bị kill và foreground
service vẫn trụ. Cũng đã kiểm chứng: **phát hiện dừng** dựa trên chuyển động (phần cứng GPS tắt khi đứng
yên), foreground service **sống qua forced deep Doze**, và đường **resume** chạy thông suốt khi được kích
hoạt.

**Đường đánh thức cần miễn trừ battery-optimization trên OEM này, và khi có, nó chạy.** Lần đầu: với
app đứng yên, chạy nền, màn hình tắt trên MIUI *không* có miễn trừ, một lần đi bộ thật **không** sinh ra
geofence-exit hay activity-transition nào, nên tracking không bao giờ resume. Đó là lý do kinh điển khiến
background location "chết ngoài thực địa" trên ROM OEM Trung Quốc. Code đánh thức chưa bao giờ là vấn đề
(đã review + `changePace` resume chạy được); chỉ là OS/OEM giữ lại broadcast đánh thức với app chưa miễn
trừ. Một **A/B trên cùng thiết bị đã xác nhận cách chữa**: khi áp dụng miễn trừ battery-optimization, đúng
lần đi bộ đó đã đánh thức app (**95 fix chạy nền so với 0 khi chưa miễn trừ**), và **EXIT/ENTER của geofence
người dùng được ghi lại**. Nên bản này ship kèm một luồng tắt battery-optimization / OEM auto-start hạng nhất
(`requestIgnoreBatteryOptimizations()`, `openSettings('autostart')`, opt-in plugin
`enableBatteryOptimizationExemption`). Odometer vẫn bị cộng dư ở đầu phiên do fix cache cũ (chưa có bộ lọc
speed-jump).

**Vẫn chưa kiểm chứng / đã biết lỗi** (đừng dựa vào các phần này): **phân phối nền/suspended trên iOS** (iOS
mới chỉ chạy trên simulator, chưa bao giờ trên iPhone thật), **HTTP sync** (chưa nối server), và luồng
**boot/headless** của Android (`HeadlessDispatcher` đã hiện thực nhưng chưa kiểm chứng trên thiết bị).
Các location row được gắn `event`
(`motionchange`/`activitychange`/`geofence`) để một trace nền có thể kiểm toán mà không cần JS listener; cả
ba tag (và migration SQLite cho cột đó) đều đã kiểm chứng trên thiết bị Android, và row `activitychange`
cùng migration cũng đã kiểm chứng trên **simulator** iOS. Một lưu ý trên iOS: đường
luồng từ `CMMotionActivityManager` tới `onActivity` sinh ra row đó **không** chạy được trên simulator
(`isActivityAvailable()` trả về false), nên nửa này vẫn cần một chiếc iPhone thật.

Đây là một thư viện giai đoạn đầu, pre-1.0. Luồng theo dõi trên Android đã được kiểm chứng trên phần cứng
thật, gồm cả phân phối khi chạy nền và, khi có miễn trừ battery-optimization, đường đánh thức geofence.
**iOS phần lớn mới kiểm chứng trên simulator, chỉ có luồng stop/teardown là đã chạy trên iPhone thật**, nên
hãy coi phần còn lại của tầng iOS là chưa kiểm chứng cho tới khi nó được chạy trên thiết bị. Bản ghi theo
từng năng lực về cái gì đã và chưa được chạy nằm ở
[trang trạng thái](https://anhtuank7c.github.io/expo-background-geolocation/vi/reference/status/). Mảng này
đầy rẫy những repo có README tuyên bố parity đầy đủ trên code chưa từng được chạy thật; điểm khác biệt thật
sự duy nhất của dự án này là không làm vậy.

## Những gì hoạt động theo thiết kế, và những gì chưa

Đã hiện thực:

- State machine hai trạng thái với stop detection và distance filter co giãn
  ([docs/state-machine.md](docs/state-machine.md)): cơ chế tiết kiệm pin cốt lõi
- Foreground service trên Android (`foregroundServiceType="location"`), notification thường trực kèm
  action dừng
- iOS cập nhật liên tục + stationary region bằng `CLCircularRegion` + backstop significant-change,
  xử lý relaunch nền qua một `ExpoAppDelegateSubscriber`
- Activity recognition trên cả hai nền tảng (activity transitions của Play Services /
  `CMMotionActivityManager`)
- Queue upload bằng SQLite với ngữ nghĩa claim/release nên crash giữa chừng lúc upload không mất dữ
  liệu, kèm việc dọn theo tuổi và theo số lượng
- Sync HTTP: `WorkManager` trên Android, `URLSession` + background-task assertion trên iOS
- API geofencing được lưu bền qua các lần reboot
- Odometer có loại bỏ nhiễu (jitter)
- Luồng xin quyền background-location hai bước cho Android 10+
- Expo config plugin cho cả hai nền tảng, có các tuỳ chọn tắt

Cố tình **chưa** làm (mỗi chỗ đều có `TODO` tại vị trí tương ứng):

- **Android headless JS** (`HeadlessDispatcher.kt`): đã hiện thực qua `AppLoaderProvider` của
  expo-modules-core và `HeadlessJsTaskContext` của React Native, nên callback `registerHeadlessTask`
  đã được nối. Nó biên dịch được nhưng chưa chạy trên thiết bị (`TODO(headless-verify)`); sự kiện vẫn
  được lưu và sync bất kể thế nào.
- **Geofence paging**: Android giám sát 100 region, iOS chỉ 20. Vượt giới hạn đó các geofence thừa
  âm thầm bất hoạt (iOS ghi một cảnh báo). Cần giám sát N gần nhất, tính lại ở mỗi `motionchange`.
- **`watchPosition`**: trả về stub; bên gọi nhận luồng `location` bình thường.
- **Android không có GMS**: chưa có fallback `LocationManager` cho thiết bị thiếu Play Services.
- **iOS background `URLSession`**: upload hiện vẫn cần app còn thức.
- **Sống sót sau force-quit**: xem bên dưới.

## So với `expo-location/next` của Expo

Kể từ Expo SDK 58, câu hỏi hiển nhiên là *"tại sao không dùng luôn module location mới của chính
Expo?"* Hai thứ nằm ở các tầng khác nhau của stack. `expo-location/next` (beta) là một **binding
nền tảng hiện đại**: lấy một fix, watch khi app đang mở, nhận fix ở background qua một task
`expo-task-manager`. Thư viện này là một **sản phẩm tracking**: một mô hình chuyển động, một hàng
đợi bền và HTTP sync dựng trên cùng lớp API nền tảng đó.

| Khả năng | expo-background-geolocation (thư viện này) | `expo-location/next` |
|---|---|---|
| Phát hiện dừng theo chuyển động + odometer | Có | Không (thay bằng *profile* nguồn thô) |
| Geofencing (+ paging vô hạn) | Có (chưa verify trên thiết bị) | Không |
| Hàng đợi SQLite bền + HTTP sync | Có (sync chưa chạy thật với server) | Không (tự lưu trữ) |
| Nhận dạng hoạt động + bộ event phong phú | Có | Không |
| Chọn provider Android (kể cả không Play Services) | Có, `locationProvider` (đường framework chưa verify trên thiết bị) | Có, `LocationProvider` |
| Đường liên tục iOS | `CLLocationManager` (16.x) rồi `liveUpdates` (17+, chưa verify) | `CLLocationUpdate.liveUpdates` (17+) |
| Reverse-geocode / geocode | Không | Có |
| Độ chín | tiền-1.0, phần lớn chưa verify trên thiết bị | Expo core; beta, nhưng đã chạy thử rộng rãi |

Đáng chú ý, `expo-location/next` đã ship sẵn trên `CLLocationUpdate.liveUpdates` (roadmap iOS #1
của thư viện này) và một `LocationProvider` Android không-Play-Services (roadmap #5): xác nhận độc
lập cho cả hai hướng đi, và là một bản tham chiếu được bảo trì để đọc thay vì tự nghĩ ra.

**Quy tắc chung:** cần *"người dùng đang ở đâu lúc này / stream khi app đang mở / thỉnh thoảng lấy
fix ở background"*? Hãy chọn `expo-location/next`: nó nhẹ hơn và bám theo nền tảng. Cần geofencing,
một hàng đợi bền offline, tiết kiệm pin theo chuyển động, một odometer, hoặc sync sống sót qua
process death? Đó là việc của thư viện này.

Bản đối chiếu đầy đủ từng option, gồm cả SDK thương mại `react-native-background-geolocation` mà dự
án này hiện thực lại và cách tier iOS 17+ so với source `liveUpdates` của `expo-location/next`, ở
trong [`docs/parity.md`](docs/parity.md).

## Vấn đề force-quit trên iOS

Apple chỉ ghi nhận việc relaunch một app đã bị terminate cho các dịch vụ significant-change, visits và
region-monitoring, và chỉ khi có quyền `Always`. Tính đến iOS 26 có những báo cáo đáng tin từ lập
trình viên rằng **việc relaunch này không còn xảy ra nữa**, cho cả significant-change lẫn region
monitoring.

Hãy kiểm chứng điều này trên một thiết bị iOS 26 thật trước khi xây bất cứ thứ gì dựa trên nó. Nếu nó
đúng, con đường duy nhất còn lại để nhận vị trí sau force-quit là
`CLLocationPushServiceExtension` (một process extension riêng được đánh thức bằng một location push
qua APNs) vốn cần entitlement `com.apple.developer.location.push`, một App Group dùng chung, quyền
`Always`, *và* hạ tầng server để gửi push. Đó là mô hình kéo (pull): không có server thì không có vị trí.

Thư viện này nhắm tới "hoạt động khi ở nền hoặc bị suspended", không phải "sống sót sau force-quit".
Đó là một quyết định phạm vi có chủ đích.

## Cài đặt

```sh
npx expo install expo-background-geolocation
```

Thêm plugin vào `app.json`:

```json
{
  "expo": {
    "plugins": [
      ["expo-background-geolocation", {
        "locationAlwaysAndWhenInUsePermission": "We record your route in the background so your trips are complete even when the app is closed.",
        "motionPermission": "Motion data lets us detect when you stop moving, which saves a lot of battery."
      }]
    ]
  }
}
```

Cần một development build. Không thể chạy trong Expo Go.

## Cách dùng

```ts
import BackgroundGeolocation from 'expo-background-geolocation';

// Ở module scope, một lần.
const sub = BackgroundGeolocation.onLocation(
  (location) => console.log('[location]', location.coords),
  (error) => console.warn('[location error]', error)
);

BackgroundGeolocation.onMotionChange(({ isMoving, location }) => {
  console.log(isMoving ? 'started moving' : 'went stationary', location.coords);
});

await BackgroundGeolocation.ready({
  desiredAccuracy: -1,
  distanceFilter: 10,
  stopTimeout: 5,
  stationaryRadius: 150,
  url: 'https://api.example.com/locations',
  autoSync: true,
  stopOnTerminate: false,
  startOnBoot: true,
  notification: { title: 'Trip in progress', text: 'Recording your route' },
});

const status = await BackgroundGeolocation.requestPermission();
await BackgroundGeolocation.start();
```

## Tài liệu

| Tài liệu | Nội dung |
| --- | --- |
| [`docs/README.md`](docs/README.md) | Mục lục tài liệu (tiếng Anh và tiếng Việt), kèm danh sách sơ đồ |
| [`docs/integration.md`](docs/integration.md) | Cài đặt, cấu hình plugin và các tuỳ chọn tắt, luồng xin quyền, chạy example, xử lý sự cố |
| [`docs/roadmap.md`](docs/roadmap.md) | Kế hoạch hiện thực và thứ tự các milestone |
| [`CLAUDE.md`](CLAUDE.md) | Thoả thuận làm việc cho Claude Code: invariants, roadmap, anti-goals |
| [`docs/architecture.md`](docs/architecture.md) | Sáu lớp, vì sao controller là singleton, trạng thái bền, ngữ nghĩa của queue |
| [`docs/modules.md`](docs/modules.md) | Mọi module và hàm, đánh dấu phần nào chưa hiện thực |
| [`docs/flows.md`](docs/flows.md) | Cold start, start/stop, chuyển stationary, đánh thức, sync, geofence, quyền |
| [`docs/state-machine.md`](docs/state-machine.md) | Thuật toán, đường cong elasticity, và phân tầng cho iOS 17+ |
| [`docs/parity.md`](docs/parity.md) | Toàn bộ 81 config option của SDK thương mại kèm nhận định, cùng các anti-goal |
| [`docs/platform-compliance.md`](docs/platform-compliance.md) | Yêu cầu của Play Console và App Review, dòng thời gian phiên bản, checklist phát hành |
| [`diagrams/`](diagrams/) | Mã nguồn draw.io nhiều trang cho mọi sơ đồ |

## Kiến trúc

```
src/                      TypeScript API: lớp duy nhất mà app chạm vào
  types.ts                Config, Location, Geofence, events
  index.ts                facade BackgroundGeolocation
  BackgroundGeolocationModule.ts    binding requireNativeModule

android/.../
  BackgroundGeolocationModule.kt    Façade kiểu Expo DSL. Không logic.
  TrackingController.kt             Bộ điều phối toàn tiến trình (singleton)
  MotionStateMachine.kt             thuật toán lõi. Thuần, test được trên JVM
  TrackingService.kt                Foreground service + notification
  LocationEngine.kt                 FusedLocationProvider + activity transitions
  GeofenceEngine.kt                 GeofencingClient
  LocationStore.kt                  SQLite queue + sổ đăng ký geofence
  SyncWorker.kt                     Upload HTTP qua WorkManager
  TransitionReceiver.kt             Broadcast geofence/activity (đường đánh thức)
  BootReceiver.kt                   startOnBoot

ios/
  BackgroundGeolocationModule.swift Façade kiểu Expo DSL. Không logic.
  TrackingController.swift          Bộ điều phối toàn tiến trình (singleton)
  MotionStateMachine.swift          bản sinh đôi của bản Kotlin, sửa cùng nhau
  LocationEngine.swift              CLLocationManager + CMMotionActivityManager
  GeofenceEngine.swift              Giám sát region
  LocationStore.swift               SQLite queue + sổ đăng ký geofence
  SyncService.swift                 Upload qua URLSession
  BackgroundGeolocationAppDelegate.swift   điểm vào khi relaunch ở nền

plugin/                   Expo config plugin (manifest, Info.plist)
```

Hai invariant đáng gìn giữ:

1. **Không đặt logic tracking trong các file module.** Expo module được tạo và huỷ cùng với React
   context; tracking thì không được như vậy. Mọi thứ nằm trong singleton `TrackingController`, với
   trạng thái bền trong SharedPreferences/UserDefaults và SQLite.
2. **Hai state machine là sinh đôi.** Chúng được viết để so sánh được từng dòng một cách có chủ đích.
   Khi chúng lệch nhau, hai nền tảng hành xử khác nhau và thư viện không còn đáng tin.

## Checklist build đầu tiên

1. `cd example && npx expo run:android`: sửa lỗi compile Kotlin
2. `npx expo run:ios`: sửa lỗi compile Swift
3. Cấp quyền, `start()`, đi bộ 200m, xác nhận có sự kiện `location`
4. Ngồi yên 6 phút, xác nhận `motionchange isMoving:false` và GPS dừng
5. Đi ra khỏi stationary radius, xác nhận nó đánh thức trở lại
6. Đưa app xuống nền, lặp lại bước 3 đến 5
7. Android: `adb shell am kill <pkg>`, đi bộ, xác nhận geofence đánh thức lại tiến trình
8. iOS 26: force-quit, đi bộ 1km, xem có gì đến không (xem phần trên)
9. Rồi, và chỉ khi đó, mới lo chuyện tinh chỉnh

## Viết test

`MotionStateMachine` trên cả hai nền tảng nhận một clock tiêm vào (injectable clock) và không chạm API
nền tảng nào, nên toàn bộ lớp quyết định test được bằng unit test mà không cần thiết bị:

```kotlin
val machine = MotionStateMachine(Config(stopTimeout = 1f), clock = { fakeNow })
machine.start()
machine.onLocation(fix(speed = 0f, at = fakeNow))
fakeNow += 61_000
assertTrue(machine.onTick().any { it is Effect.SetStationaryGeofence })
```

Hãy bắt đầu từ đó. Đây là nơi rẻ nhất để bắt những bug mà nếu không thì cần một chiếc xe và cả một
buổi chiều.

## Cùng tác giả

Các gói Expo-native giấy phép MIT khác của cùng tác giả:

- [expo-morph-menu](https://anhtuank7c.github.io/expo-morph-menu/): một nút nổi biến hình thành menu, rồi thành một route expo-router toàn màn hình và quay lại.
- [expo-morph-carousel](https://anhtuank7c.github.io/expo-morph-carousel/): một carousel mà các ảnh tan chảy vào nhau như chất lỏng khi lật trang, vẽ bằng Skia.
- [expo-stt](https://anhtuank7c.github.io/expo-stt/): speech-to-text cho Expo với hành vi giống nhau trên iOS, Android và web.
- [expo-pdf-reader](https://github.com/anhtuank7c/expo-pdf-reader): một trình đọc PDF nhanh trên PDFium với chú thích, tìm kiếm và ký.

## Giấy phép

MIT
