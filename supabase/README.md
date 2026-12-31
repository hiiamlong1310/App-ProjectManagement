# Cài đặt Supabase cho app

Làm một lần, theo đúng thứ tự. Cần: tài khoản Supabase và tài khoản Gmail dùng để gửi mã.

## 1. Tạo project
1. Vào https://supabase.com/dashboard, chọn **New project**.
2. Region chọn **Southeast Asia (Singapore)** hoặc **Northeast Asia (Seoul)** cho nhanh.
3. Đặt Database password và cất kỹ. App không dùng mật khẩu này.

## 2. Tạo bảng và quyền
1. Mở **SQL Editor > New query**, dán toàn bộ `schema.sql`, bấm **Run**. Kết quả phải là "Success".
2. Tạo query mới, dán `first-admin.sql`, thay email và tên của bạn, bấm **Run**. Bạn là admin đầu tiên.

Khi có bản `schema.sql` mới, chỉ cần dán và chạy lại, dữ liệu đã nhập được giữ nguyên. App nhắc admin bằng dòng "The database needs an update" khi cần chạy lại. Supabase có thể hỏi xác nhận vì trong file có lệnh `drop` và `delete`: các lệnh này chỉ thay hàm, quyền cũ và dọn thông báo cũ, bấm chạy tiếp.

## 3. Gửi email bằng Gmail
Không dùng mật khẩu Gmail thường. Google yêu cầu một mật khẩu ứng dụng riêng:
1. Bật xác minh 2 bước tại https://myaccount.google.com/security.
2. Tạo mật khẩu ứng dụng tại https://myaccount.google.com/apppasswords. Google cho 16 ký tự, chép ngay vì chỉ hiện một lần.
3. Trong Supabase, mở **Authentication > Emails > SMTP Settings**, bật **Enable custom SMTP** và điền:

| Ô | Giá trị |
|---|---|
| Sender email | địa chỉ Gmail của bạn |
| Sender name | Project Management |
| Host | `smtp.gmail.com` |
| Port | `465` |
| Username | địa chỉ Gmail của bạn |
| Password | 16 ký tự mật khẩu ứng dụng, bỏ dấu cách |

Chỉ điền mật khẩu ứng dụng vào Supabase. Không ghi vào repo, không gửi cho ai. Lộ thì xóa ở trang tạo mật khẩu ứng dụng.
Khi bạn đổi mật khẩu Google, mật khẩu ứng dụng cũ mất hiệu lực: tạo cái mới và điền lại vào Supabase, nếu không app sẽ ngừng gửi được mã.

## 4. Mẫu email chứa mã
Trong **Authentication > Emails > Templates**, sửa **cả hai** mẫu dưới đây, dán cùng nội dung `email-code.html`:
- **Confirm sign up**: gửi cho người vào lần đầu.
- **Magic link or OTP**: gửi khi quên mật khẩu.

Subject: `Your Project Management code`. Phải làm bước 3 trước, vì project miễn phí mới tạo không cho sửa mẫu khi còn dùng máy chủ email của Supabase.

## 5. Cài đặt đăng nhập
- **Authentication > URL Configuration > Site URL**: địa chỉ app trên GitHub Pages.
- **Authentication > Sign In / Providers > Email**:
  - **Confirm email: BẬT. Không được tắt**, nếu tắt thì ai cũng đăng ký được bằng email của người khác.
  - **Allow new users to sign up: BẬT**, để mọi người tự đăng ký được.
  - Minimum password length: `8`.
  - Email OTP expiration: `3600` giây. Email OTP length: `6`.

## 6. Nối app trên GitHub với Supabase
App chỉ cần hai thông tin, ghi trong một file: `config.js`.

**Lấy hai thông tin ở Supabase**
1. Mở project, bấm **Connect** ở đầu trang, hoặc vào **Settings > API Keys**.
2. Chép **Project URL**, dạng `https://abcdefgh.supabase.co`. Không lấy phần `/rest/v1` phía sau.
3. Chép **Publishable key**, dạng `sb_publishable_...`.

**Điền vào GitHub**
1. Mở repo trên GitHub, bấm vào file `config.js`, bấm biểu tượng cây bút (**Edit this file**).
2. Sửa dòng `supabase:` thành như sau, giữ nguyên dấu nháy:
   ```js
   supabase: { url: 'https://abcdefgh.supabase.co', key: 'sb_publishable_...' },
   ```
3. Bấm **Commit changes**, chọn commit thẳng vào `main`.
4. Chờ 1 đến 2 phút. Tab **Actions** hiện dấu xanh là trang đã cập nhật. Mở app và bấm Ctrl+F5, phải thấy màn hình **Sign in**.

Publishable key để công khai được, vì quyền nằm trong cơ sở dữ liệu. **Không bao giờ** điền secret key, service_role key hay mật khẩu database: repo này ai cũng xem được.

Không cần bật mục **GitHub Integration** trong Supabase. Mục đó dùng để tự chạy file thay đổi cơ sở dữ liệu từ repo, app này không dùng.

**Nếu không chạy**
| Hiện tượng | Cách xử lý |
|---|---|
| Vẫn thấy dữ liệu mẫu | `config.js` chưa lưu hoặc trang chưa cập nhật. Xem tab Actions rồi bấm Ctrl+F5 |
| Setup needed | URL sai dạng, hoặc đã điền nhầm secret key |
| Could not reach the server | Mạng đang chặn `supabase.co`, hoặc URL sai |
| The email could not be sent | Kiểm tra lại bước 3 |
| Email chỉ có link, không có mã | Chưa sửa đủ hai mẫu ở bước 4 |
| The database is not set up yet | Chưa chạy `schema.sql` ở bước 2 |

## 7. Vào lần đầu
1. Mở app, chọn **Create an account**, nhập đúng email admin ở bước 2, nhận mã, đặt mật khẩu. Bạn vào thẳng với quyền Admin.
2. Gửi địa chỉ app cho mọi người. Ai cũng tự đăng ký được bằng **Create an account**.
3. Người mới thấy **Waiting for approval**. Admin vào **Settings > Accounts**, bấm **Approve** để cho vào với quyền Member, hoặc bấm vào tên để chọn quyền khác.
4. Muốn cho vào thẳng, không cần duyệt: bật **Let new people in without approval**. Địa chỉ app là công khai, nên khi bật, bất kỳ ai tìm thấy trang cũng đăng ký và đọc được toàn bộ dữ liệu.

Admin cũng có thể tự thêm người bằng **Add account**. Người đó nhận mã qua email, mở app, chọn **I have a code**.

## Quyền
| | Admin | Supervisor | Member |
|---|---|---|---|
| Duyệt, thêm, khóa, đổi quyền tài khoản | ✔ | | |
| Tạo việc mới | ✔ | ✔ | ✔ |
| Sửa tên việc, Time needed, Priority, Important, thẻ, trạng thái, lý do Blocked, ghi chú, link | tất cả | tất cả | việc của mình |
| Đặt, sửa, dừng lặp lại (Repeat) | tất cả | tất cả | việc của mình |
| Gộp, đổi tên, bỏ thẻ trên mọi việc | ✔ | ✔ | |
| Đổi ngày bắt đầu, Due date (CP); xóa việc | ✔ | ✔ | gửi yêu cầu, Admin hoặc Supervisor duyệt |
| Giao việc cho người khác | ✔ | ✔ | gửi yêu cầu, người được giao, Supervisor hoặc Admin đồng ý |
| Thêm, sửa, xóa việc nhỏ | tất cả | tất cả | trong việc của mình; giao cho người khác thì người đó, Supervisor hoặc Admin đồng ý |
| Đánh dấu xong việc nhỏ | tất cả | tất cả | trong việc của mình, và việc nhỏ được giao cho mình |
| Library: thêm nhánh, sửa, chuyển, xóa | ✔ | ✔ | gửi đề xuất, Supervisor hoặc Admin duyệt |
| Duyệt yêu cầu | ✔ | ✔ | chỉ việc được giao cho mình |
| Đổi tên và bộ phận (Role or department) của chính mình | ✔ | ✔ | ✔ |
| Tên dự án, danh sách thành viên, giờ làm việc, ngày nghỉ lễ | ✔ | ✔ | |
| Cập nhật tiến độ và báo cáo ngày | tất cả | tất cả | việc của mình |
| Xếp giờ trong lịch (Schedule) | tất cả | tất cả | lịch của mình, với việc hoặc việc nhỏ được giao cho mình |
| Xem | tất cả | tất cả | tất cả |

Đổi quyền: **Settings > Accounts**, bấm Member, Supervisor hoặc Admin ngay trên dòng của người đó. Admin không tự hạ quyền mình được.

Yêu cầu chờ duyệt hiện ở đầu tab **Today | Schedule** (đề xuất tài liệu thì ở **Library**), kèm số trên menu. Người duyệt cũng nhận thông báo ở chuông trong app. App không gửi email khi có yêu cầu mới.

Thông báo do cơ sở dữ liệu tạo và mỗi người chỉ đọc được của mình. Việc quá hạn được kiểm tra mỗi ngày một lần, khi Supervisor hoặc Admin đầu tiên trong ngày mở app.

Việc lặp lại do cơ sở dữ liệu tạo khi có người mở app trong ngày đó, không cần cài lịch chạy riêng.

Quyền được chặn trong cơ sở dữ liệu (`schema.sql`). `js/access.js` chỉ ẩn nút trên màn hình. Đổi quy tắc thì sửa cả hai.

## Giới hạn của gói miễn phí
- 500 MB dữ liệu. App chỉ lưu chữ và link nên rất lâu mới đầy.
- **Tạm dừng nếu không ai dùng trong 1 tuần**, ví dụ dịp Tết. Dữ liệu còn nguyên, admin vào dashboard bấm Resume.
- **Không có sao lưu tự động.** Vào Settings > Download backup định kỳ.
- Tối đa 30 email mỗi giờ, mỗi người cách nhau 60 giây. Đăng ký mở cho mọi người nên người lạ cũng có thể dùng hết số này; khi đó chờ một giờ.

## Kiểm tra
`npm i --no-save @electric-sql/pglite` rồi `npm test`: chạy `schema.sql` trên Postgres thật và thử vượt quyền từng vai trò.
