# State machine chuyển động

> [English](state-machine.md) và **Tiếng Việt**. Bản tiếng Anh là bản chính; bản này là bản dịch thứ cấp.

Ý tưởng duy nhất khiến việc tracking ở background trở nên kham nổi.

![State machine chuyển động: các trạng thái STOPPED, MOVING và STATIONARY, pipeline mỗi fix, và elastic distance filter](../diagrams/exports/motion-state-machine.png)

## Vấn đề

GPS liên tục tốn khoảng 10-25% pin điện thoại mỗi giờ. Một tracker ngây thơ
giữ nó bật suốt cả phiên. Nhưng một thiết bị được tracking phần lớn thời gian là đứng yên
(đang đỗ, trong nhà, đang ngủ) và một thiết bị đứng yên không tạo ra thông tin nào
tương xứng với lượng pin đã tiêu.

## Thiết kế

Hai state. Phần cứng chạy trong một trong hai.

```
                       stationary geofence EXIT
                     ┌─────────────────────────────┐
                     │  (or activity != STILL      │
                     │   above minimumConfidence)  │
                     ▼                             │
   ┌──────────────────────┐        ┌───────────────┴──────┐
   │        MOVING        │        │     STATIONARY       │
   │                      │───────▶│                      │
   │ • GPS on             │ speed  │ • GPS off            │
   │ • distanceFilter,    │ below  │ • one OS geofence    │
   │   scaled by speed    │ thresh │   at the last fix    │
   │ • locations recorded │ for    │ • activity updates   │
   │                      │ stop-  │ • significant-change │
   │                      │ Timeout│   backstop (iOS)     │
   └──────────────────────┘        └──────────────────────┘
```

Ở `STATIONARY`, thứ duy nhất đang chạy là một region monitor cấp OS,
được phục vụ bởi phần cứng mà hệ điều hành vốn đã poll cho mục đích của chính nó. Chi phí biên:
xấp xỉ bằng không.

## Các transition

**MOVING → STATIONARY.** Mỗi fix đến được kiểm tra với
`stopSpeedThreshold` (mặc định 0.8 m/s). Fix dưới ngưỡng đầu tiên khởi động một
timer; `stopTimeout` phút chuyển động liên tục dưới ngưỡng thì commit
transition. Bất kỳ fix nhanh hơn nào cũng reset timer.

Một ticker 30 giây (`onTick`) tồn tại vì trường hợp đáng quan tâm là trường hợp mà
các fix *ngừng đến*: một thiết bị trở nên bất động trong nhà thường không tạo ra
update nào thêm nữa, nên một timer thuần do fix điều khiển sẽ không bao giờ kích hoạt.

Khi không có speed (thường gặp trong nhà, và CoreLocation báo `-1`)
speed được suy ra từ độ dịch chuyển trên thời gian trôi qua giữa các fix.

**STATIONARY → MOVING.** Một trong hai tín hiệu đánh thức nó:

- stationary geofence báo một exit (có thẩm quyền, có thể trễ vài phút)
- activity recognition báo không-`still` trên `minimumActivityConfidence`
  (nhanh, thỉnh thoảng sai)

`stopDetectionDelay` có thể giữ một exit đã xác nhận trong N phút, để triệt tiêu GPS
jitter ở biên của region. Mặc định 0.

## Elastic distance filter

Một `distanceFilter` cố định lấy mẫu với tần suất tỷ lệ thuận với speed, điều này
ngược đời. Đi bộ ở 1.4 m/s với filter 10m cho ra một fix mỗi ~7s. Lái xe
ở 28 m/s cho ra một fix mỗi ~0.4s: nhiều hơn xa so với nhu cầu của bất kỳ consumer nào, và nó
chi phối pin và kích thước payload.

Vì vậy filter được scale theo speed và snap về một bội số của giá trị gốc:

```
if speed <= 5 m/s:  filter = distanceFilter
else:               filter = distanceFilter × round((speed / 5) × elasticityMultiplier)
                    capped at distanceFilter × 20
```

`elasticityMultiplier = 0` tắt nó đi. Đường cong là một heuristic, không phải vật lý:
hãy tinh chỉnh nó theo chính các trace của bạn.

## Loại bỏ jitter của odometer

Mỗi fix cộng khoảng cách của nó so với fix trước đó vào odometer, nhưng **chỉ khi
khoảng cách đó vượt quá trung bình độ chính xác của hai fix**. Không có
guard này, một điện thoại nằm trên bàn sẽ tích lũy hàng kilomet từ nhiễu GPS. Đó là một
phép kiểm tra hai dòng và nó là sự khác biệt giữa một odometer dùng được và một cái
vô nghĩa.

## iOS 17+: nền tảng giờ đã làm một phần việc này

Thiết kế ở trên được viết cho một thế giới mà app điều khiển phần cứng định vị
trực tiếp. Trên iOS đó không còn là giả định best-practice nữa.

`CLLocationUpdate.liveUpdates` (iOS 17+) **tự pause khi thiết bị đứng yên và
tự resume trở lại**, và có thể relaunch một app đã bị terminate ở background khi đã có update
sẵn sàng. iOS 18 còn thêm việc pause và resume `liveUpdates` quanh các background transition
khi app không yêu cầu sử dụng ở background. Đó là cùng công việc với machine MOVING ↔
STATIONARY ở trên: được làm bởi code có truy cập sensor fusion mà ta không thấy.

Vì vậy trên iOS vai trò của machine nên chia tầng theo deployment target:

| Target | Ai điều khiển phần cứng | Machine vẫn sở hữu cái gì |
|---|---|---|
| iOS 18+ | `CLLocationUpdate.liveUpdates` + `CLServiceSession(.always)` | elastic `distanceFilter`, accuracy gate, odometer, persistence, sync, geofence policy |
| iOS 17 | `liveUpdates` + `CLBackgroundActivitySession` | như trên |
| iOS 15-16 | machine này, đúng như đã viết | mọi thứ |

Trên hai tầng đầu, machine hạ cấp từ *bộ điều khiển phần cứng* xuống *policy engine*.
Việc phát hiện dừng phần lớn không còn là vấn đề của ta: điều này gỡ bỏ thứ khó tinh chỉnh nhất trên
iOS, và một lượng kha khá code.

Nửa Android giữ nguyên machine đầy đủ. Không có thứ tương đương ở nền tảng: FusedLocationProvider
sẽ giao update vô hạn với tần suất bất kỳ mà nó được yêu cầu, và không có gì tắt nó đi
khi thiết bị đỗ. Việc phát hiện dừng trên Android là của ta phải tự lo.

Đây là sự bất đối xứng khiến "hai state machine là sinh đôi" trở thành một quy tắc có dấu sao:
nửa *policy* phải giữ giống hệt nhau, trong khi nửa điều khiển phần cứng trở thành
chỉ-dành-cho-iOS-15-16. Khi hiện thực việc chia tầng, hãy giữ code policy ở hình dạng chung và
chỉ guard phần thực thi effect.

## Các default không phải là gì

Các default trong `Config` là điểm khởi đầu hợp lý, không phải giá trị đã kiểm chứng:

| Thiết lập | Mặc định | Đánh đổi |
|---|---|---|
| `stationaryRadius` | 150m | Nhỏ hơn thì phản ứng nhanh hơn, dễ kích hoạt nhầm do jitter. Dưới 100m thì không đáng tin trên cả hai nền tảng |
| `stopTimeout` | 5 min | Ngắn hơn thì tiết kiệm pin, có nguy cơ cắt một chuyến đi tại một đèn đỏ dài |
| `stopSpeedThreshold` | 0.8 m/s | Dưới tốc độ đi bộ chậm. Quá cao thì một người đi bộ chậm bị đọc là đã dừng |
| `locationAccuracyFilter` | 100m | Lỏng hơn thì nhận các fix làm hỏng odometer; chặt hơn thì loại bỏ các fix đô thị dùng được |
| `minimumActivityConfidence` | 50 | Thấp hơn thì đánh thức nhanh hơn và thường xuyên hơn; cao hơn thì bỏ lỡ lúc bắt đầu chuyến đi |

Việc tinh chỉnh những giá trị này trên các mẫu thiết bị, các trình quản lý điện năng của OEM và các kiểu
chuyển động thực tế chính là công việc thực sự của thư viện này, và nó không bao giờ xong. Code ở trên là
phần dễ.
