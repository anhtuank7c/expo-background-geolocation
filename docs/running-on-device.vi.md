# Chạy app ví dụ trên thiết bị thật

> [English](running-on-device.md) và **Tiếng Việt**

Định vị nền chỉ đáng tin khi đã chạy trên phần cứng thật: simulator/emulator không tái hiện được
Doze, OEM chặn chạy nền, iOS suspend, `liveUpdates` tự pause/resume, hay việc OS relaunch. Hướng dẫn
này đi qua việc cài app dev-build trong [`example/`](../example) lên một thiết bị **Android** và
**iOS** thật, rồi đọc kết quả theo cách trung thực: từ hàng đợi SQLite, không phải log trên màn hình.

> **Ví dụ không chạy được trong Expo Go.** Package có native code nên cần development build. Đây là
> các build `npx expo run:*`, không phải Expo Go.

## Yêu cầu trước

```bash
npm install            # ở THƯ MỤC GỐC repo, không phải example/. Xem example/README.md
cd example
```

Ví dụ resolve package từ `../src` và dùng chung `node_modules` ở gốc; cài bên trong `example/` sẽ tạo
bản sao thứ hai của React và gây lỗi khó truy.

---

## Android (thiết bị thật)

Đây là nền tảng dự án đã xác minh trên phần cứng. **Không** cần tài khoản trả phí.

1. **Bật developer options + USB debugging** trên máy: Settings → About phone → chạm *Build number*
   7 lần → quay lại → Developer options → bật **USB debugging**.
2. **Kết nối** máy bằng cáp và chấp nhận prompt "Allow USB debugging?". Xác nhận đã thấy máy:
   ```bash
   adb devices        # máy của bạn hiện là "device" (không phải "unauthorized")
   ```
3. **Build và cài** dev build (lần đầu sẽ compile Kotlin):
   ```bash
   npx expo run:android --device
   ```
   Nếu có nhiều máy, `--device` cho bạn chọn.
4. **Cấp quyền** khi app hỏi: *While using the app* trước, rồi **Allow all the time** (Android 10+
   hiện quyền định vị nền ở một prompt riêng, muộn hơn; luồng ở [`docs/flows.md`](flows.md) §7).
5. Để test sát thực tế, ban đầu để máy **ngoài whitelist battery-optimization**, rồi so sánh với khi
   đã whitelist: đường wake của OEM phụ thuộc vào nó (xem bảng trạng thái trong `CLAUDE.md`).

Sau lần cài đầu, `npx expo start --dev-client` reload JS mà không cần build lại.

---

## iOS (thiết bị thật) với Apple ID *miễn phí*

**Không** cần tài khoản Apple Developer Program trả phí ($99/năm) để chạy lên iPhone của chính bạn,
và Apple ID miễn phí là đủ cho mọi thứ dự án cần xác minh. Định vị nền dựa trên một background mode
trong `Info.plist` (config plugin khai báo sẵn) cộng một quyền runtime, không phải entitlement trả
phí. Thứ duy nhất tài khoản miễn phí chặn mà liên quan tới ta là `CLLocationPushServiceExtension`,
vốn phục vụ đường **force-quit**, một anti-goal cố ý (xem [`docs/parity.md`](parity.md)), nên không
phần nào của việc xác minh bản viết lại theo tier bị chặn.

Bạn cần một **máy Mac có Xcode** và iPhone chạy **iOS 17 hoặc 18** để thử tier hiện đại
(`liveUpdates`, `CLServiceSession`, `CLMonitor`). Trên iOS 16.4-16.x app chạy đường Legacy
`CLLocationManager`.

1. **Bật Developer Mode** trên iPhone (bắt buộc từ iOS 16): Settings → Privacy & Security →
   **Developer Mode** → bật → khởi động lại → xác nhận.
2. **Thêm Apple ID** vào Xcode: Xcode → Settings → Accounts → **+** → Apple ID (miễn phí).
3. **Đặt signing**. Mở workspace và chọn target:
   ```bash
   open example/ios/bggeoexample.xcworkspace
   ```
   Target `bggeoexample` → **Signing & Capabilities** → "Automatically manage signing" (đã tick) →
   **Team** = *(Tên bạn) (Personal Team)*. Bundle id đã là `vn.meohamhoc.bglocation` duy nhất (một
   placeholder `com.example.*` bị free provisioning từ chối với "failed to register bundle
   identifier"); nếu bạn fork, đổi sang reverse-DNS id của riêng bạn trong
   [`example/app.json`](../example/app.json).
4. **Build và cài** (lần đầu compile Swift):
   ```bash
   npx expo run:ios --device        # chọn iPhone, hoặc truyền --device "<tên>"
   ```
5. **Tin cậy chứng chỉ** trên máy: Settings → General → VPN & Device Management → tin cậy chứng chỉ
   developer.
6. **Cấp "Always"** khi được hỏi: tier hiện đại cần nó để giao hàng nền và relaunch.

### Những lưu ý của tài khoản miễn phí quan trọng cho các test này

| Lưu ý | Vì sao quan trọng ở đây |
| --- | --- |
| **Hết hạn ký sau 7 ngày** | Provisioning profile miễn phí ngừng mở app sau 7 ngày. Ổn cho một phiên test; chạy lại `expo run:ios --device` để ký lại. Không ổn cho soak nhiều tuần không giám sát. |
| **Rút cáp trước khi test relaunch** | Debugger của Xcode giữ app sống và che mất hành vi thật suspend → terminate → OS-relaunch. Mở app từ màn hình chính, rút cáp, để nó tự background/suspend. |
| **Đọc từ SQLite, không phải UI** | App bị background/relaunch không có JS event sink; persistence là native và vô điều kiện (bất biến #5), nên DB mới là nguồn sự thật. Xem bên dưới. |

---

## Đọc kết quả từ hàng đợi SQLite

Log trên màn hình chỉ hiện những gì tới khi JS còn sống. Với các lần chạy nền, suspend hay relaunch,
hãy soi trực tiếp hàng đợi native: đây là cách mọi tuyên bố đã xác minh trong `CLAUDE.md` được đo.

**Android** (app debuggable nên `run-as` dùng được):

```bash
# dump toàn bộ bảng locations
adb shell "run-as vn.meohamhoc.bglocation sqlite3 \
  /data/data/vn.meohamhoc.bglocation/databases/expo_background_geolocation.db \
  'SELECT datetime(timestamp/1000,\"unixepoch\"),is_moving,event,geofence_action,odometer FROM locations ORDER BY timestamp;'"
```

Nếu máy không có `sqlite3`, copy DB ra ngoài:
`adb shell "run-as vn.meohamhoc.bglocation cat databases/expo_background_geolocation.db" > dump.db` rồi mở
`dump.db` trên máy tính.

**iOS**: Xcode → **Window → Devices and Simulators** → iPhone → chọn app → menu bánh răng →
**Download Container...**. Chuột phải file `.xcappdata` → *Show Package Contents* →
`AppData/Library/Application Support/expo_background_geolocation.sqlite`. Mở bằng SQLite viewer bất kỳ
và truy vấn bảng `locations`.

Các cột đáng theo dõi: `event` (`location` / `motionchange` / `geofence` / `activitychange`),
`is_moving`, `geofence_identifier` / `geofence_action`, `accuracy`, `odometer`, `timestamp`.

---

## Cần thử gì (và còn gì chưa chứng minh trên iOS)

Theo walkthrough có thứ tự trong
[`example/README.md`](../example/README.md#what-to-exercise-in-order): start → đi bộ → đứng yên →
wake → geofence → sync → background → kill. Trên Android đường đó đã xác minh trên phần cứng. Trên iOS
nó **mới chỉ chạy trên simulator**; một lần chạy thật chính là thứ đóng các mục đang mở theo dõi bởi
`TODO(live-verify)`:

- `liveUpdates` tự pause khi đứng yên và tự resume (iOS 17+);
- background session giữ giao hàng sống khi suspend;
- OS **relaunch** một app đã terminate, và giao hàng nền của iOS 18 `CLServiceSession(.always)`;
- biên geofence `CLMonitor` thật sự kích hoạt (dự kiến trễ 3-5 phút);
- các thay đổi concurrency `@MainActor` hoạt động đúng trên đường Legacy.

> **Sync** HTTP mặc định chưa nối server trong ví dụ: thêm một `url` trong `App.tsx` để thử. Xem
> [`example/README.md`](../example/README.md#configuration).

Khi một lần chạy iOS xác nhận các điều trên, cập nhật bảng trạng thái `CLAUDE.md` và hàng M1 trong
[`roadmap.md`](roadmap.md) từ Đang làm (compile) sang Xong (đã xác minh). Trước đó, đừng mô tả tier hiện đại
iOS là chạy được: xem [trạng thái build trong README](../README.vi.md).
