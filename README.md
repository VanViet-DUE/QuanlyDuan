# ITFlow

ITFlow quản lý dự án CNTT, thành viên, nhiệm vụ, duyệt kết quả và trao đổi nội bộ. PostgreSQL trên Neon lưu tài khoản, phiên đăng nhập, dự án, liên kết, nhiệm vụ, kết quả nộp và tin nhắn. Tệp tải qua tích hợp Google được lưu trong thư mục Google Drive của dự án.

## 1. Tạo cơ sở dữ liệu trên Neon

1. Tạo project trên Neon. Chọn branch và database cho ITFlow. Có thể dùng database `neondb` Neon tạo sẵn hoặc tạo database riêng tên `itflow` trong Neon Console.
2. Mở **SQL Editor**, chọn đúng **branch**, **database** và vai trò có quyền tạo bảng. Dán toàn bộ nội dung [schema.sql](schema.sql), rồi bấm **Run**. Script tạo bảng, khóa ngoại và chỉ mục. Chạy lại script sẽ giữ dữ liệu đã có. [Hướng dẫn Neon SQL Editor](https://neon.com/docs/get-started/query-with-neon-sql-editor)
3. Bấm **Connect**, chọn cùng branch và database, rồi sao chép chuỗi kết nối PostgreSQL cho biến môi trường `DATABASE_URL`. Có thể chọn **Connection pooling** cho ứng dụng web. [Hướng dẫn kết nối Neon](https://neon.com/docs/connect/connect-from-any-app)

ITFlow cũng tự áp dụng `schema.sql` khi khởi động. Trên cơ sở dữ liệu mới, lần khởi động đầu tạo đúng một tài khoản PM từ hai biến quản trị bên dưới. Khi đã có PM, những lần chạy tiếp theo giữ tài khoản hiện có. Dữ liệu mẫu và SQLite cũ đã được xóa.

## 2. Chạy local

Cài Node.js 24. Từ thư mục dự án, chạy các lệnh PowerShell sau.

```powershell
npm.cmd ci
if (!(Test-Path -LiteralPath .env)) { Copy-Item .env.example .env }
```

Mở `.env` và điền chuỗi kết nối Neon, email PM và mật khẩu PM dài từ 10 đến 128 ký tự.

```dotenv
DATABASE_URL=postgresql://USER:PASSWORD@HOST/DATABASE?sslmode=require
ITFLOW_ADMIN_EMAIL=your-email@example.com
ITFLOW_ADMIN_PASSWORD=your-private-password
```

Chạy `npm.cmd run dev` để tạo CSS và khởi động máy chủ. Mở [ITFlow](http://127.0.0.1:3000) rồi đăng nhập bằng tài khoản PM đã đặt. PM có thể cấp tài khoản cho nhóm từ **Quản lý tài khoản**. Giữ `.env` và chuỗi kết nối trong môi trường riêng.

## 3. Triển khai online

### Vercel

1. Đưa mã nguồn lên GitHub, rồi vào **Vercel → Add New → Project** và import repository. Giữ **Root Directory** tại thư mục chứa [vercel.json](vercel.json) và chọn **Node.js 24.x**. Cấu hình trong repo tự build giao diện và định tuyến API, không cần `npm start` trên Vercel.
2. Trong **Environment Variables → Production**, đặt `DATABASE_URL` bằng chuỗi kết nối **pooled** tới đúng branch và database Neon của hệ thống đang chạy. Dùng database đang có dữ liệu để giữ tài khoản, dự án và lịch sử; chỉ đặt `ITFLOW_ADMIN_EMAIL` và `ITFLOW_ADMIN_PASSWORD` nếu database chưa có PM. Không đưa `.env` vào GitHub. Nếu bật Preview, nên dùng database/branch Neon riêng.
3. Bấm **Deploy**. Mở `<URL ứng dụng>/healthz` để kiểm tra API trả về `{"ok":true}`, rồi đăng nhập vào trang chính. Nếu thêm biến sau khi deploy, hãy deploy lại một lần để áp dụng. Khởi động mới không xóa hay khởi tạo lại dữ liệu hiện có.

Vercel tự cung cấp tên miền ứng dụng. Nếu chỉ muốn dùng một tên miền cố định, đặt `ITFLOW_ORIGIN` thành URL HTTPS của tên miền đó. Để triển khai trực tiếp không qua GitHub, có thể dùng [Vercel CLI](https://vercel.com/docs/projects/deploy-from-cli); `.vercelignore` loại các tệp môi trường và dữ liệu cục bộ khỏi bản tải lên.

### Render Blueprint

1. Giải nén gói triển khai và đưa các tệp đã giải nén lên một repository GitHub. Đặt `render.yaml` cùng cấp với `package.json` trong thư mục gốc của repository.
2. Trên Render, chọn **New → Blueprint**, kết nối repository và điền `DATABASE_URL` trong phần biến môi trường. Dùng chuỗi kết nối của cơ sở dữ liệu Neon đang chạy ITFlow. Render dùng URL HTTPS của dịch vụ để cấu hình ITFlow. [Hướng dẫn Render Blueprints](https://render.com/docs/infrastructure-as-code)
3. Khi trạng thái chuyển sang **Live**, mở URL HTTPS Render cung cấp và đăng nhập bằng tài khoản PM hiện có trong Neon. Nếu dùng cơ sở dữ liệu Neon mới, thêm `ITFLOW_ADMIN_EMAIL` và `ITFLOW_ADMIN_PASSWORD` trong phần **Environment** rồi triển khai lại để tạo PM.

Blueprint đặt máy chủ ở Singapore và dùng gói Free để thử triển khai. Gói Free có thể tạm dừng sau thời gian không sử dụng, nên lượt truy cập đầu tiên sau đó có thể mất thêm thời gian. [Giới hạn của Render Free](https://render.com/docs/free)

### Cấu hình thủ công hoặc dùng nhà cung cấp khác

ITFlow cần một web service Node.js 24. Dùng các thiết lập dưới đây nếu tạo service thủ công. [Hướng dẫn Render Web Services](https://render.com/docs/web-services)

| Thiết lập | Giá trị |
| --- | --- |
| Build command | `npm ci --include=dev && npm run build` |
| Start command | `npm start` |
| Health check path | `/healthz` |
| `NODE_ENV` | `production` |
| `DATABASE_URL` | Chuỗi kết nối Neon |
| `ITFLOW_ADMIN_EMAIL` | Email PM ban đầu, chỉ cần khi Neon chưa có PM |
| `ITFLOW_ADMIN_PASSWORD` | Mật khẩu PM ban đầu, chỉ cần khi Neon chưa có PM |
| `ITFLOW_ORIGIN` | URL HTTPS của web. Render tự điền qua `RENDER_EXTERNAL_URL` nếu dùng tên miền mặc định |

Khi chạy production, máy chủ lắng nghe trên `0.0.0.0` và ưu tiên cổng `PORT` của nền tảng. Trên Render, ITFlow lấy `RENDER_EXTERNAL_URL` nếu chưa đặt `ITFLOW_ORIGIN`. Khi dùng proxy trên nền tảng khác, chuyển tiếp nguyên header `Host` và chỉ đặt `ITFLOW_PROXY_HOPS` nếu biết số lớp proxy tin cậy.

Có thể dùng [Dockerfile](Dockerfile) trên nền tảng hỗ trợ Docker. Truyền các biến môi trường ở bảng trên khi chạy container. Tệp tạm lúc tải lên Google Drive không cần ổ đĩa gắn lâu dài.

## 4. Nộp kết quả và kết nối Google Drive

- Thành viên dùng **Nhiệm vụ của tôi → Nộp bằng link** để gửi kết quả. PM dùng **Liên kết chung** trong tổng quan dự án để chia sẻ tài liệu cho thành viên. Google OAuth chỉ cần cho thao tác tải tệp, tải thư mục và tạo Google Docs, Sheets hoặc Slides ngay từ ITFlow.
- Nếu cần các chức năng trên, bật **Google Drive API**, tạo OAuth client loại **Web application** và thiết lập `ITFLOW_GOOGLE_CLIENT_ID` cùng `ITFLOW_GOOGLE_CLIENT_SECRET`. Đăng ký callback `http://127.0.0.1:3000/api/google/callback` khi thử local hoặc `<ITFLOW_ORIGIN>/api/google/callback` khi chạy online. [Hướng dẫn Google OAuth](https://developers.google.com/identity/protocols/oauth2/web-server)
- PM gắn thư mục Drive vào dự án và cấp quyền thêm tệp cho thành viên. Người nộp kết nối tài khoản Google của họ trong chi tiết nhiệm vụ. Kết nối Google gắn với phiên đăng nhập và dùng được qua nhiều instance, cho đến khi token hết hạn hoặc người dùng ngắt kết nối.
- Trên Vercel, đăng ký callback `https://<tên-miền-vercel>/api/google/callback` cho đúng tên miền người dùng mở. Mỗi lượt tải tệp/thư mục trực tiếp giới hạn **4 MiB** để chừa chỗ cho phần dữ liệu multipart trong [giới hạn request của Vercel](https://vercel.com/docs/functions/limitations#request-body-size). Với tệp lớn hơn, tải lên Drive rồi chọn **Nộp bằng link**. Chạy local hoặc trên Render giữ giới hạn **100 MiB**.

Chạy `npm.cmd test` để kiểm tra schema PostgreSQL, khởi tạo PM, phân quyền và luồng nộp kết quả. Các bài kiểm thử dùng PostgreSQL nhúng riêng.
