import Link from "next/link";
import { usePathname } from "next/navigation";

const items = [
  { label: "Dashboard", href: "/dashboard" },
  { label: "AI Chat", href: "/chat" },
  { label: "Restaurants", href: "/restaurants" },
  { label: "Cart", href: "/cart" },
  { label: "Orders", href: "/orders" },
  { label: "Profile", href: "/profile" },
];

export function DesktopSidebar() {
  const pathname = usePathname();
  return (
    <aside className="hidden w-64 shrink-0 border-r border-stone-200 bg-white lg:flex lg:flex-col">
      <Link href="/dashboard" className="flex h-20 items-center gap-3 px-6">
        <span className="grid h-10 w-10 place-items-center rounded-2xl bg-emerald-700 text-sm font-black text-white">
          TG
        </span>
        <span className="font-black tracking-tight text-[#17211b]">
          Twiggy Genie
        </span>
      </Link>
      <nav className="flex-1 px-4 py-5" aria-label="Primary navigation">
        <div className="space-y-1.5">
          {items.map((item) => {
            const active =
              item.href === "/dashboard"
                ? pathname === "/dashboard"
                : pathname === item.href ||
                  pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.label}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-11 items-center rounded-2xl px-4 text-sm font-bold transition ${
                  active
                    ? "bg-emerald-50 text-emerald-800"
                    : "text-stone-600 hover:bg-stone-50 hover:text-stone-900"
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </div>
      </nav>
      <div className="m-4 rounded-2xl border border-emerald-100 bg-emerald-50 p-4">
        <p className="text-xs font-bold text-emerald-800">Genie dashboard</p>
        <p className="mt-1 text-xs leading-5 text-emerald-900/70">
          Authentication and session foundation.
        </p>
      </div>
    </aside>
  );
}
