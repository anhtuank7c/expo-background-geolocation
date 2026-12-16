# Hướng dẫn tích hợp

> [English](integration.md) và **Tiếng Việt**. Bản tiếng Anh là bản chính; bản này là bản dịch thứ cấp.

Cách thêm `expo-background-geolocation` vào một ứng dụng: cài đặt, cấu hình plugin, xin permission
theo đúng yêu cầu của các store, bắt đầu tracking, và gỡ các lỗi thường gặp.

> **Trạng thái.** Thư viện này mới là scaffold: native code chưa được compile hay chạy trên thiết bị
> (xem [trạng thái build trong README](../README.md)). Các bước dưới
> đây mô tả cách tích hợp dự kiến; hãy chuẩn bị gặp lỗi compile native ở lần build đầu tiên, và báo lại
> những gì bạn tìm thấy.

## 1. Yêu cầu

- Một **development build** hoặc một release build. Module có native code, nên nó **không thể chạy trong
  Expo Go**.
- Expo SDK 58 trở lên, React Native 0.88 trở lên.
- Android: `compileSdk`/`targetSdk` 34+ để có hành vi foreground service của Android 14 cho đúng.
- iOS: deployment target 16.4 trở lên (mức sàn của `expo-modules-core` cho SDK này).

## 2. Cài đặt

```sh
npx expo install expo-background-geolocation
```

Thêm config plugin vào `app.json` (hoặc `app.config.js`). Các chuỗi permission trên iOS là bắt buộc.
Apple từ chối các lý do mơ hồ, nên hãy mô tả ứng dụng thực sự làm gì:

```json
{
  "expo": {
    "plugins": [
      [
        "expo-background-geolocation",
        {
          "locationAlwaysAndWhenInUsePermission": "We record your route in the background so your trips are complete even when the app is closed.",
          "locationWhenInUsePermission": "We show your location on the map.",
          "motionPermission": "Motion data lets us detect when you stop moving, which saves battery."
        }
      ]
    ]
  }
}
```

Sau đó build lại native project:

```sh
npx expo prebuild --clean   # regenerate android/ and ios/ with the plugin applied
npx expo run:android        # or run:ios
```

### Các tùy chọn của plugin

| Option | Platform | Default | Effect |
| --- | --- | --- | --- |
| `locationAlwaysAndWhenInUsePermission` | iOS | Không có | `NSLocationAlwaysAndWhenInUseUsageDescription`. Cố tình không có default. |
| `locationWhenInUsePermission` | iOS | Không có | `NSLocationWhenInUseUsageDescription`. |
| `motionPermission` | iOS | Không có | `NSMotionUsageDescription`, cho việc phát hiện dừng dựa trên activity. |
| `temporaryFullAccuracyPurposeKey` / `temporaryFullAccuracyPermission` | iOS | Không có | Một purpose key + chuỗi cho `requestTemporaryFullAccuracy`. |
| `enableBackgroundLocation` | Android | `true` | Đặt `false` để không đưa `ACCESS_BACKGROUND_LOCATION` vào manifest. |
| `enableActivityRecognition` | Android | `true` | Đặt `false` để bỏ `ACTIVITY_RECOGNITION`. |
| `enableStartOnBoot` | Android | `true` | Đặt `false` để bỏ `RECEIVE_BOOT_COMPLETED` và boot receiver. |
| `enableBatteryOptimizationExemption` | Android | `false` | Đặt `true` để khai báo `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS`, bật hộp thoại miễn trừ một chạm. Nhạy cảm với Play. Xem §7. |

Plugin thêm background mode `location` trên iOS và các mục foreground-service, geofence và (tùy chọn)
boot trên Android. Xem [platform-compliance.md](platform-compliance.md) để biết nên khai báo những
background mode nào và vì sao tập này được giữ ở mức tối thiểu.

### Chỉ foreground (không có background permission)

Google Play từ chối background location cho những tính năng mà một foreground service có thể phục vụ.
Nếu ứng dụng chỉ cần tracking khi đang mở, hãy đặt `enableBackgroundLocation: false`:

```json
["expo-background-geolocation", { "enableBackgroundLocation": false }]
```

Hãy hiểu đánh đổi trước đã: không có `ACCESS_BACKGROUND_LOCATION`, Android từ chối **tạo** một location
foreground service khi ứng dụng đang ở background: đó chính là đường wake-up khi rời khỏi trạng thái
đứng yên. Khi đó tracking chỉ hoạt động khi ứng dụng ở foreground. Đây là một đường đi hạng nhất được
ghi rõ trong tài liệu, không phải một cờ ẩn.

## 3. Xin permission (kèm prominent disclosure)

Google Play yêu cầu một **prominent disclosure được hiển thị trước runtime permission prompt**, trong
quá trình sử dụng bình thường, có chứa từ "location" cùng một trong số "background" / "when the app is
closed" / "always in use" / "when the app is not in use". Hãy hiển thị màn hình hoặc hộp thoại của riêng
bạn trước, rồi gọi `requestPermission()`:

```ts
// After the user has read and accepted your disclosure screen:
const status = await BackgroundGeolocation.requestPermission();
```

Trên Android 10+, background location phải là một prompt **thứ hai, riêng biệt** sau khi foreground
permission đã được cấp; lớp native sắp xếp trình tự này giúp bạn và resolve khi cả hai đã được trả lời.
Trên iOS, `requestPermission()` ánh xạ sang chuỗi nâng cấp When-In-Use → Always.

Hãy lắng nghe các thay đổi của provider thay vì xây dựng UI permission bên trong thư viện:

```ts
BackgroundGeolocation.onProviderChange((state) => {
  // state.status, state.gps, state.network, state.accuracyAuthorization
});
```

## 4. Cách dùng tối thiểu

Gọi `ready()` một lần khi ứng dụng khởi động, ở phạm vi module nếu có thể, trước mọi thứ khác:

```ts
import BackgroundGeolocation from 'expo-background-geolocation';

const sub = BackgroundGeolocation.onLocation(
  (location) => console.log('[location]', location.coords),
  (error) => console.warn('[location error]', error),
);

BackgroundGeolocation.onMotionChange(({ isMoving, location }) => {
  console.log(isMoving ? 'started moving' : 'went stationary', location.coords);
});

await BackgroundGeolocation.ready({
  desiredAccuracy: -1, // High
  distanceFilter: 10,
  stopTimeout: 5,
  stationaryRadius: 150,
  url: 'https://api.example.com/locations',
  autoSync: true,
  stopOnTerminate: false,
  startOnBoot: true,
  notification: { title: 'Trip in progress', text: 'Recording your route' },
});

await BackgroundGeolocation.start();
```

Config được lưu bền ở lớp native, nên một lần cold start sau khi process chết sẽ tiếp tục với các thiết
lập trước đó. Truyền `reset: true` để loại bỏ chúng. Danh sách option đầy đủ nằm trong
[parity.md](parity.md), và mọi method cùng event nằm trong [modules.md](modules.md).

### Lưu bền và sync

Mỗi location được ghi vào SQLite **trước khi** nó được phát ra JS, nên không mất gì khi không có
listener (hay hoàn toàn không có JS). Khi đã đặt `url` và `autoSync: true`, queue sẽ tự upload; nếu
không, hãy gọi `BackgroundGeolocation.sync()`. Kiểm tra queue bằng `getCount()` và `getLocations()`.

## 5. Chạy ví dụ

Ứng dụng [`example/`](../example) trong repository thực thi toàn bộ bề mặt API (start/stop, `changePace`,
`getCurrentPosition`, geofence, odometer, sync) với một nhật ký sự kiện hiển thị trên màn hình.

```sh
npm install              # in the repository root
cd example
npx expo run:android     # or: npx expo run:ios (needs a Mac)
```

Xem [`example/README.md`](../example/README.md) để biết cần thử những gì, theo thứ tự, và danh sách kiểm
tra trên thiết bị.

## 6. Khắc phục sự cố

| Symptom | Likely cause and fix |
| --- | --- |
| `Cannot find native module 'BackgroundGeolocation'` | Đang chạy trong Expo Go, hoặc native project chưa được build lại. Hãy dùng một development build và chạy `npx expo prebuild --clean` rồi `expo run:*`. |
| Không có event `location` khi đang đi bộ | Permission chưa được cấp, hoặc dịch vụ vị trí đang tắt. Kiểm tra `onProviderChange` / `getProviderState()`. Trên Android, xác nhận notification của foreground service đang hiển thị. |
| Event dừng sau vài phút đứng yên | Đúng như dự kiến: state machine đã chuyển sang **stationary** và tắt GPS để tiết kiệm pin. Lẽ ra bạn đã thấy `motionchange isMoving:false`. Nó thức dậy khi rời khỏi stationary-geofence (`stationaryRadius`, mặc định 150 m). |
| Tracking chết khi ứng dụng bị đưa ra background (Android) | `ACCESS_BACKGROUND_LOCATION` chưa được cấp, hoặc `enableBackgroundLocation: false`. Android không thể tạo location foreground service từ background nếu không có nó. |
| Không có gì sau force-quit | Ngoài phạm vi theo thiết kế. Xem [phần force-quit của README](../README.md#the-ios-force-quit-problem). |
| Chỉ báo vị trí trên iOS vẫn sáng / pin vẫn tụt sau khi `stop()` | Giám sát geofence đi theo phiên tracking. `stop()` gỡ bỏ việc giám sát geofence (chỉ báo tắt đi); `start()` / `startGeofences()` sẽ bật lại các geofence đã lưu. Nếu chỉ báo vẫn sáng, có thể một phiên chỉ-geofence (`startGeofences()`) đang chạy, hoặc một geofence được thêm sau khi `stop()` (thêm khi đã dừng chỉ lưu vào registry; nó không được giám sát cho đến lần start kế tiếp). Registry geofence vẫn tồn tại qua `stop()`; việc giám sát thì không. |
| Tracking dừng qua đêm trên một máy cụ thể, hoặc không bao giờ resume sau khi đứng yên | Doze / tối ưu pin của OEM (Xiaomi, Oppo, Vivo, Huawei, ...). Broadcast đánh thức lúc đứng yên không được gửi tới app đã bị idle. Chạy luồng miễn trừ. Xem §7. |
| `stationaryRadius` dưới 25 m cảnh báo / thoát sai | Không nền tảng nào tôn trọng một bán kính nhỏ như vậy; nhiễu GPS gây ra thoát sai. Hãy dùng 150 m trở lên. |
| Upload không bao giờ xảy ra | Chưa đặt `url`, `autoSync` đang tắt, hoặc (iOS) ứng dụng đang bị suspended: background `URLSession` chưa được hiện thực, nên upload trên iOS hiện cần ứng dụng còn thức. |
| Geofence vượt quá cap không làm gì cả | Android giám sát 100 region, iOS chỉ 20. Geofence paging ("infinite geofencing") chưa được hiện thực; xem [parity.md](parity.md). |

Với các vấn đề mà bảng không bao phủ, hãy mở một
[bug report](https://github.com/anhtuank7c/expo-background-geolocation/issues/new?template=bug_report.yml)
với `debug: true`, `logLevel: 5` và native log được đặt khớp với những gì thiết bị đang làm.

## 7. Tối ưu pin và auto-start của OEM (Android)

Đây là lý do lớn nhất khiến tracking nền "chạy trên máy mình" nhưng chết trên máy người dùng. Khi app
đứng yên, nó tắt GPS và dựa vào broadcast geofence-exit (và activity-transition) để thức dậy khi người
dùng di chuyển lại. Trên các OEM tối ưu pin mạnh (Xiaomi/MIUI, Oppo/ColorOS, Vivo, Huawei) **hệ điều
hành không gửi các broadcast đó tới app đã bị cho ngủ**, nên tracking âm thầm không bao giờ resume. Đã
quan sát trên thiết bị thật: khi app chưa được miễn trừ, một lần đi bộ đầy đủ không tạo ra wake-up nào;
foreground service và toàn bộ code đánh thức đều đúng. Chỉ là broadcast không bao giờ tới.

Cách khắc phục là xin miễn trừ cho app. Đưa nó vào onboarding, sau khi đã cấp quyền:

```ts
// Sau khi requestPermission() thành công và start() đang chạy:
if (!(await BackgroundGeolocation.isIgnoringBatteryOptimizations())) {
  await BackgroundGeolocation.requestIgnoreBatteryOptimizations();
  // Hộp thoại là bất đồng bộ; kiểm tra lại khi người dùng quay lại màn hình.
}

// Xiaomi/Oppo/Vivo/Huawei còn một công tắc "auto-start" RIÊNG. Không đặt được bằng
// code, và chỉ MIUI cho đọc, nên hãy kiểm tra, rồi đưa người dùng tới màn hình đó:
if ((await BackgroundGeolocation.isAutoStartEnabled()) !== 'enabled') {
  await BackgroundGeolocation.openSettings('autostart');
}
```

- `requestIgnoreBatteryOptimizations()` trả về `true` nếu app đã được miễn trừ. Nếu chưa, nó hiện hộp
  thoại **một chạm** khi app khai báo permission (plugin `enableBatteryOptimizationExemption: true`),
  hoặc **danh sách cài đặt** tối ưu pin khi không, rồi trả về `false`. Kiểm tra lại bằng
  `isIgnoringBatteryOptimizations()` sau đó.
- `openSettings('autostart')` deep-link tới trình quản lý auto-start của OEM khi nhận diện được ROM, và
  fallback về trang chi tiết app nếu không. Tên component không có tài liệu và khác nhau theo phiên bản,
  nên hãy coi là best-effort và hướng dẫn người dùng bằng lời của bạn.
- `isAutoStartEnabled()` đọc công tắc đó dưới dạng tri-state (`'enabled'` / `'disabled'` / `'unknown'`)
  để onboarding xác nhận auto-start thay vì đẩy người dùng vào mù. Chỉ MIUI expose (qua app-op reflection);
  mọi máy khác trả về `'unknown'`. **Đừng coi `'unknown'` là "tắt"**: nghĩa là không đọc được trên máy
  này, nên fallback sang hướng dẫn người dùng (và các trang theo hãng bên dưới). Không OEM nào có API để
  *đặt* công tắc này.

**Chính sách Play:** `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` là permission nhạy cảm. Google Play yêu cầu
một Permissions Declaration giải trình; một tính năng nền bền, do người dùng khởi tạo như theo dõi vị trí
liên tục là use case được chấp nhận. Nếu không muốn khai báo đó, hãy để `enableBatteryOptimizationExemption`
tắt: luồng vẫn chạy qua danh sách cài đặt, chỉ là không có hộp thoại một chạm.

### Hướng dẫn theo từng OEM: dontkillmyapp.com

Các bước cụ thể khác nhau theo hãng *và* theo phiên bản ROM, nhiều tới mức không thể tài liệu hóa (hay
deep-link đáng tin) từ một thư viện. [**dontkillmyapp.com**](https://dontkillmyapp.com/) là catalog do cộng
đồng duy trì (libre; [urbandroid-team/dont-kill-my-app](https://github.com/urbandroid-team/dont-kill-my-app))
đúng về chuyện này: hướng dẫn khắc phục từng bước theo từng hãng, kèm điểm mức độ 0-5: Xiaomi và Huawei bị
chấm **5** (tệ nhất), Samsung và OnePlus ngay sau. Mỗi hãng có một trang cố định tại
`https://dontkillmyapp.com/<vendor>` (vd `/xiaomi`, `/samsung`, `/huawei`, `/oppo`, `/vivo`, `/realme`).

Khi `openSettings('autostart')` không deep-link được một máy (tên component OEM không có tài liệu và đổi
theo phiên bản ROM), một fallback hướng dẫn tốt là mở trang đó cho đúng hãng của người dùng:

```ts
import * as Device from 'expo-device';
import { Linking } from 'react-native';

const vendor = (Device.manufacturer ?? '').toLowerCase();
await Linking.openURL(`https://dontkillmyapp.com/${vendor}`); // trang chung cho hãng không rõ
```

Site cũng có một app benchmark (`com.urbandroid.dontkillmyapp`) để người dùng chạy và xem máy mình diệt tác
vụ nền mạnh tới đâu. Hãy coi đây là nguồn chuẩn, luôn cập nhật cho các bước đặc thù theo máy mà luồng này
không thể tự bao phủ.
