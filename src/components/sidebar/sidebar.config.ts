/**
 * CẤU HÌNH MENU SIDEBAR
 * ------------------------------------------------------------
 * Muốn thêm danh mục / danh mục con: chỉ cần sửa file này.
 *
 * - section : nhóm lớn (VD: "TỔNG QUAN", "HỆ THỐNG")
 * - item    : danh mục. Có `href` => là link.
 *             Có `children` => là nhóm thu gọn/mở rộng (như "TE", "IT" trong mẫu).
 * - badge   : số hiển thị bên phải (tùy chọn)
 *
 * Ví dụ thêm danh mục con cho "Cấu hình":
 *   {
 *     key: "cau-hinh",
 *     label: "Cấu hình",
 *     icon: "⚙️",
 *     children: [
 *       { key: "cau-hinh-chung", label: "Cài đặt chung", icon: "🛠️", href: "/cau-hinh" },
 *       { key: "cau-hinh-may",   label: "Danh sách máy", icon: "🏭", href: "/cau-hinh/may", badge: 12 },
 *     ],
 *   }
 */

export type NavItem = {
  key: string;
  label: string;
  icon?: string;
  href?: string;
  badge?: number | string;
  children?: NavItem[];
};

export type NavSection = {
  key: string;
  title: string;
  items: NavItem[];
};

export const sidebarSections: NavSection[] = [
  {
    key: "tong-quan",
    title: "TỔNG QUAN",
    items: [{ key: "trang-chu", label: "Trang chủ", icon: "🔷", href: "/" }],
  },
  {
    key: "he-thong",
    title: "HỆ THỐNG",
    items: [
      { key: "cau-hinh", label: "Cấu hình", icon: "⚙️", href: "/cau-hinh" },
      { key: "ket-noi", label: "Kết nối", icon: "🔌", href: "/ket-noi" },
      { key: "automate-msteam", label: "AutoMate MSTeam", icon: "🤖", href: "/automate-msteam" },
    ],
  },
];
