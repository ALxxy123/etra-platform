import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { ChevronDown, Search, X } from "lucide-react";
import { activeWorkspacePath, filterAdminNavigation } from "./adminNavigationModel";
import type { NavGroup } from "./config";

/** تنقّل مساحات العمل (الإدارة والمرشد): بحث، مجموعات قابلة للطي، وتحديد دقيق. */
export function AdminNavigation({
  groups,
  onNavigate,
  root = "/admin",
  searchLabel = "ابحث في أقسام الإدارة",
}: {
  groups: NavGroup[];
  onNavigate?: () => void;
  root?: string;
  searchLabel?: string;
}) {
  const { pathname } = useLocation();
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const active = activeWorkspacePath(pathname, groups, root);
  const visible = filterAdminNavigation(groups, query);
  return (
    <>
      <label className="admin-nav-search">
        <Search size={17} aria-hidden />
        <input
          type="search"
          aria-label={searchLabel}
          placeholder="ابحث عن قسم…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {query && (
          <button
            type="button"
            aria-label="مسح البحث"
            onClick={() => setQuery("")}
          >
            <X size={16} aria-hidden />
          </button>
        )}
      </label>
      {visible.length === 0 && (
        <p className="admin-nav-empty" role="status">
          لا توجد أقسام مطابقة.
        </p>
      )}
      {visible.map((group) => {
        const open = Boolean(query.trim()) || !collapsed.includes(group.title);
        return (
          <section className="dash-nav-group" key={group.title}>
            <button
              type="button"
              className="admin-nav-heading"
              aria-expanded={open}
              onClick={() =>
                setCollapsed((current) =>
                  current.includes(group.title)
                    ? current.filter((title) => title !== group.title)
                    : [...current, group.title],
                )
              }
            >
              <span>{group.title}</span>
              <ChevronDown
                size={15}
                aria-hidden
                className={open ? "" : "is-collapsed"}
              />
            </button>
            {open && (
              <div className="dash-nav-group__items">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      aria-current={active === item.to ? "page" : undefined}
                      className={`dash-sidebar__link ${active === item.to ? "dash-sidebar__link--active" : ""}`}
                      onClick={onNavigate}
                    >
                      <Icon size={18} strokeWidth={1.8} aria-hidden />
                      <span className="dash-sidebar__label">{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>
        );
      })}
    </>
  );
}
