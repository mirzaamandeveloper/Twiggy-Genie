import { UserMenu } from "./UserMenu";

export function AppHeader({ title }: { title: string }) {
  return (
    <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-stone-200/80 bg-white/90 px-4 backdrop-blur-xl sm:px-6 lg:h-20 lg:px-8">
      <div className="flex items-center gap-3">
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-700 text-xs font-black text-white lg:hidden">
          TG
        </span>
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-emerald-700 lg:hidden">
            Twiggy
          </p>
          <h1 className="text-lg font-black tracking-tight text-[#17211b] sm:text-xl">
            {title}
          </h1>
        </div>
      </div>
      <UserMenu />
    </header>
  );
}
