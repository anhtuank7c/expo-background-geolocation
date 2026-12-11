# Ứng dụng ví dụ expo-background-geolocation

> 🌐 [English](README.md) · **Tiếng Việt**

Ứng dụng demo cho package `expo-background-geolocation`. Nó import source của package từ `../src`, nên
một thay đổi trong thư viện sẽ xuất hiện sau khi reload mà không cần bước build nào. Cách dùng package
được ghi trong [README gốc](../README.md) và [hướng dẫn tích hợp](../docs/integration.md).

Ứng dụng thực thi toàn bộ bề mặt public trên một màn hình: start/stop, `changePace`,
`getCurrentPosition`, thêm và xóa geofence, odometer, và SQLite queue với sync thủ công — cùng một nhật
ký sự kiện trực tiếp và một headless task của Android đã được đăng ký.

> **Cái này không thể chạy trong Expo Go.** Module có native code, nên cần một development build.

## Chạy ứng dụng

Chạy `npm install` **ở thư mục gốc của repository**, không phải trong `example/`. Ví dụ dùng
`node_modules` ở gốc và resolve package từ `../src` (xem `metro.config.js`). Một bản sao thứ hai của
react hoặc react-native sẽ gây ra những lỗi khó lần ra.

```bash
npm install            # in the repository root — also installs the pre-commit hook
cd example
npx expo run:android   # first real Kotlin compile; builds and installs a dev build
npx expo run:ios       # first real Swift compile (needs a Mac)
```

Sau khi dev build được cài đặt một lần, `npm run example` (từ gốc) hoặc `npx expo start
--dev-client` (từ `example/`) sẽ khởi động Metro cho các lần reload JS tiếp theo.

Để chạy trên **thiết bị thật** — kể cả iOS với Apple ID miễn phí (không cần chương trình trả phí),
bật Developer Mode, ký app, và đọc kết quả từ hàng đợi SQLite — xem
[`docs/running-on-device.md`](../docs/running-on-device.vi.md).

Kiểm tra kiểu mà không cần thiết bị:

```bash
npm run typecheck      # from the root: package, plugin and example
```

## Cần thử những gì, theo thứ tự

Màn hình chính có các điều khiển; nhật ký sự kiện ở dưới cùng hiển thị những gì lớp native báo cáo.

1. **Start** → chấp nhận các permission prompt (foreground, rồi background trên Android 10+) → đi bộ và
   xác nhận các event `location`, với odometer tăng dần.
2. Đứng yên trong `stopTimeout` phút (5 trong ứng dụng này) → xác nhận `motionchange STATIONARY` và rằng
   các event `location` **dừng hoàn toàn** (GPS đã tắt — đây là lợi ích về pin).
3. Đi vượt quá `stationaryRadius` (150 m) → xác nhận nó thức dậy trở lại `MOVING`.
4. **Add geofence here**, đi ra ngoài rồi vào lại → xác nhận `geofence EXIT` / `ENTER`.
5. **Sync now** khi đã cấu hình một `url` → xác nhận một event `http` và số lượng trong queue giảm xuống.
6. Đưa ứng dụng ra background và lặp lại bước 1–3.
7. Android: `adb shell am kill vn.meohamhoc.bglocation`, rồi đi bộ — stationary geofence sẽ khởi động lại
   process (các event được lưu bền và sẽ sync bất kể thế nào; headless callback vẫn đang được làm dở).
8. iOS: force-quit từ app switcher và đi bộ 1 km — xem
   [lưu ý về force-quit](../README.md#the-ios-force-quit-problem) trước khi mong đợi điều gì ở đây.

## Cấu hình

Config truyền vào `ready()` nằm trong [`App.tsx`](App.tsx):

```ts
await BackgroundGeolocation.ready({
  desiredAccuracy: -1, // High
  distanceFilter: 10,
  stopTimeout: 5,
  stationaryRadius: 150,
  stopOnTerminate: false,
  startOnBoot: true,
  debug: true,
  logLevel: 4,
  notification: { title: 'Example tracking', text: 'Recording your route' },
});
```

Để theo dõi các upload, hãy thêm một `url` (và tùy chọn `autoSync: true`) trỏ tới một endpoint chấp
nhận `POST` với body JSON, rồi dùng **Sync now**. Danh sách option đầy đủ nằm trong
[`docs/parity.md`](../docs/parity.md).

Các chuỗi permission trên iOS và config của plugin nằm trong [`app.json`](app.json).

## Cấu trúc dự án

```
example/
  index.ts          entry: registerRootComponent(App), imports ./headlessTask first
  headlessTask.ts   BackgroundGeolocation.registerHeadlessTask (Android, module scope)
  App.tsx           the single demo screen: controls, stats, event log
  app.json          Expo config + the expo-background-geolocation plugin and iOS permission strings
  metro.config.js   resolves `expo-background-geolocation` to ../src and shares the root node_modules
  babel.config.js   babel-preset-expo
  tsconfig.json     extends expo/tsconfig.base, maps the package to ../src/index.ts
```

## Phiên bản

Expo SDK 58, React Native 0.88, React 19.3. Sau khi đổi phiên bản SDK, hãy chạy
`cd example && npx expo install --fix` để đồng bộ phiên bản native module với SDK.

## Trạng thái kiểm chứng

- `npm run typecheck` pass cho package, plugin và ứng dụng này.
- **Chưa build hay chạy trên thiết bị.** Kotlin và Swift chưa từng qua một compiler nào; hãy chuẩn bị
  gặp lỗi compile native ở lần `expo run:android` / `expo run:ios` đầu tiên. Sửa chúng chính là mục đích
  của lượt build đầu tiên — xem [trạng thái build trong README](../README.md).
