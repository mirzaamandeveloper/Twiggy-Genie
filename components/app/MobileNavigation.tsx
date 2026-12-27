import Link from "next/link";
import { usePathname } from "next/navigation";

export function MobileNavigation() {
  const pathname = usePathname();
  const items = [
    { label: "Home", href: "/dashboard" },
    { label: "Chat", href: "/chat" },
    { label: "Food", href: "/restaurants" },
    { label: "Cart", href: "/cart" },
    { label: "Orders", href: "/orders" },
    { label: "Profile", href: "/profile" },
  ];
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 grid h-[calc(68px+env(safe-area-inset-bottom))] grid-cols-6 border-t border-stone-200 bg-white/95 px-1 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden"
      aria-label="Mobile navigation"
    >
      {items.map((item) => {
        const active =
          item.href === "/dashboard"
            ? pathname === "/dashboard"
            : pathname === item.href ||
              pathname.startsWith(`${item.href}/`);
        return active ? (
          <Link
            key={item.label}
            href={item.href}
            aria-current="page"
            className="flex flex-col items-center justify-center gap-1 text-[11px] font-bold text-emerald-700"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
            {item.label}
          </Link>
        ) : (
          <Link
            key={item.label}
            href={item.href}
            className="flex flex-col items-center justify-center gap-1 text-[11px] font-semibold text-stone-400"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-stone-300" />
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
