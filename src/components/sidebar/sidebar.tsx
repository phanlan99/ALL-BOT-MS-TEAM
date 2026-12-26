"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import styles from "./sidebar.module.css";
import { sidebarSections, type NavItem, type NavSection } from "./sidebar.config";

type SidebarProps = {
  /** Có thể truyền menu khác, mặc định dùng sidebar.config.ts */
  sections?: NavSection[];
  title?: string;
  subtitle?: string;
};

function isActive(pathname: string, href?: string) {
  if (!href) return false;
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(href + "/");
}

function hasActiveChild(pathname: string, item: NavItem): boolean {
  return (item.children ?? []).some(
    (c) => isActive(pathname, c.href) || hasActiveChild(pathname, c)
  );
}

function Badge({ value }: { value?: number | string }) {
  if (value === undefined || value === null || value === "") return null;
  return <span className={styles.badge}>{value}</span>;
}

function SidebarItem({ item, depth }: { item: NavItem; depth: number }) {
  const pathname = usePathname();
  const hasChildren = !!item.children?.length;
  const active = isActive(pathname, item.href);
  const [open, setOpen] = useState(true);

  // Tự mở nhóm khi đang ở trang con của nhóm
  useEffect(() => {
    if (hasChildren && hasActiveChild(pathname, item)) setOpen(true);
  }, [pathname, hasChildren, item]);

  const content = (
    <>
      {item.icon && <span className={styles.icon}>{item.icon}</span>}
      <span className={styles.label}>{item.label}</span>
      <Badge value={item.badge} />
    </>
  );

  // Nhóm có danh mục con
  if (hasChildren) {
    return (
      <li>
        <button
          type="button"
          className={`${styles.item} ${styles.group}`}
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
        >
          {content}
          <span className={`${styles.chevron} ${open ? styles.chevronOpen : ""}`}>▲</span>
        </button>
        {open && (
          <ul className={styles.children}>
            {item.children!.map((child) => (
              <SidebarItem key={child.key} item={child} depth={depth + 1} />
            ))}
          </ul>
        )}
      </li>
    );
  }

  // Link thường
  return (
    <li>
      <Link
        href={item.href ?? "#"}
        className={`${styles.item} ${depth > 0 ? styles.childItem : ""} ${
          active ? styles.active : ""
        }`}
      >
        {content}
      </Link>
    </li>
  );
}

export default function Sidebar({
  sections = sidebarSections,
  title = "BOT AUTOMATE",
  subtitle = "DASHBOARD SERVER",
}: SidebarProps) {
  return (
    <aside className={styles.sidebar}>
      <div className={styles.brand}>
        <div className={styles.logo}>🔔</div>
        <div>
          <div className={styles.brandTitle}>{title}</div>
          <div className={styles.brandSub}>{subtitle}</div>
        </div>
      </div>

      <nav className={styles.nav}>
        {sections.map((section) => (
          <div key={section.key} className={styles.section}>
            <div className={styles.sectionTitle}>{section.title}</div>
            <ul className={styles.list}>
              {section.items.map((item) => (
                <SidebarItem key={item.key} item={item} depth={0} />
              ))}
            </ul>
          </div>
        ))}
      </nav>
    </aside>
  );
}
