# Tài liệu

> 🌐 [English](README.md) · **Tiếng Việt**

Mọi tài liệu đều có bản tiếng Anh và tiếng Việt. Bản tiếng Anh là bản chính; file `*.vi.md` bên cạnh
là bản dịch thứ cấp.

| Tài liệu | Nội dung | VI |
| --- | --- | --- |
| [Hướng dẫn tích hợp](integration.md) | Cài đặt, cấu hình plugin và các tuỳ chọn tắt, luồng xin quyền và prominent disclosure, chạy example, xử lý sự cố | [vi](integration.vi.md) |
| [Kiến trúc](architecture.md) | Sáu lớp, vì sao controller là singleton, trạng thái bền, ngữ nghĩa của queue, bốn invariant | [vi](architecture.vi.md) |
| [Motion state machine](state-machine.md) | Thuật toán lõi, đường cong elasticity, và phân tầng cho iOS 17+ | [vi](state-machine.vi.md) |
| [Luồng vận hành](flows.md) | Cold start, start/stop, chuyển stationary, đánh thức, sync, geofence, quyền | [vi](flows.vi.md) |
| [Tham chiếu module](modules.md) | Mọi module và hàm, đánh dấu phần nào chưa hiện thực | [vi](modules.vi.md) |
| [Feature parity](parity.md) | Mọi config option của SDK thương mại kèm nhận định, cùng các anti-goal | [vi](parity.vi.md) |
| [Tuân thủ nền tảng](platform-compliance.md) | Yêu cầu của Play Console và App Review, dòng thời gian phiên bản, checklist phát hành | [vi](platform-compliance.vi.md) |
| [Chạy trên thiết bị](running-on-device.md) | Cài ví dụ lên thiết bị Android / iOS thật (iOS dùng Apple ID miễn phí), và đọc kết quả từ hàng đợi SQLite | [vi](running-on-device.vi.md) |
| [Roadmap](roadmap.md) | Kế hoạch hiện thực, Phase 0 và các milestone 1–5 | [vi](roadmap.vi.md) |

Xem thêm [`CLAUDE.md`](../CLAUDE.md) ở gốc repo — thoả thuận làm việc cho Claude Code, kèm các
invariant kiến trúc, roadmap theo thứ tự ưu tiên, và các anti-goal.

## Sơ đồ

Các sơ đồ là một tài liệu draw.io nhiều trang duy nhất,
[`diagrams/expo-background-geolocation.drawio`](../diagrams/expo-background-geolocation.drawio). Nó mở
được trong [app.diagrams.net](https://app.diagrams.net), app desktop draw.io, hoặc extension "Draw.io
Integration" cho VS Code.

| Trang | Sơ đồ | Tài liệu |
| --- | --- | --- |
| Layer architecture | Sáu lớp, hai nền tảng cạnh nhau, và bốn invariant | [architecture](architecture.md) |
| Motion state machine | STOPPED / MOVING / STATIONARY, pipeline mỗi fix, đường cong elasticity | [state-machine](state-machine.md) |
| Android process lifecycle | Đường đánh thức, cái chết của tiến trình, và cổng chặn `ACCESS_BACKGROUND_LOCATION` | [flows](flows.md) §1, §4 |
| iOS tiered strategy | Dùng API CoreLocation nào theo deployment target, các bẫy `CLServiceSession` / `CLMonitor` | [architecture](architecture.md), [platform-compliance](platform-compliance.md) |
| Sync pipeline | fix → gate → odometer → SQLite → claim → POST → delete/release | [flows](flows.md) §5 |
| Geofence paging | Thiết kế "infinite geofencing" chưa hiện thực | [parity](parity.md), [flows](flows.md) §6 |
| Permission flow | Hai prompt của Android theo đúng thứ tự bắt buộc; một lời gọi duy nhất của iOS | [flows](flows.md) §7 |

Mã nguồn sơ đồ là nguồn chuẩn duy nhất. Xem [`diagrams/README.md`](../diagrams/README.md) để biết các
trang ánh xạ sang tài liệu ra sao và cách tạo lại chúng. Đừng sửa tay các ảnh đã export.
