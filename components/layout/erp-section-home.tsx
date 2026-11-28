import Link from "next/link";
import { ArrowLeft, ArrowUpLeft, Clock3 } from "lucide-react";

type SectionCard = {
  title: string;
  description: string;
  href?: string;
  label?: string;
};

type SectionHomeProps = {
  title: string;
  description: string;
  cards: SectionCard[];
};

/** Render only the links supplied by the permission-guarded server page. */
export default function ErpSectionHome({ title, description, cards }: SectionHomeProps) {
  const available = cards.filter((card): card is SectionCard & { href: string } => Boolean(card.href));
  const unavailable = cards.filter(card => !card.href);
  return (
    <section className="mx-auto max-w-[1600px] space-y-6" dir="rtl">
      <header className="erp-section-heading p-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 flex-1">
            <p className="erp-section-muted mb-2 text-xs font-semibold">مرکز عملیات / Sahand ERP</p>
            <h2 className="text-xl font-black sm:text-2xl">{title}</h2>
            <p className="erp-section-muted mt-3 max-w-3xl text-sm leading-7">{description}</p>
          </div>
          <div className="erp-section-muted shrink-0 rounded-xl border border-current/20 px-4 py-3 text-xs leading-6">
            <strong className="erp-section-action block text-2xl font-black tabular-nums">{available.length.toLocaleString("fa-IR")}</strong>
            مسیر قابل دسترسی
          </div>
        </div>
      </header>
      <section aria-label="امکانات قابل دسترسی" className="space-y-3">
        <h3 className="text-sm font-bold">امکانات قابل دسترسی</h3>
        {available.length === 0 ? <p role="status" className="erp-section-card erp-section-muted p-5 text-sm">در حال حاضر مسیری برای این بخش در دسترس نیست.</p> : null}
        <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {available.map(card => (
            <Link key={card.title} href={card.href} className="erp-section-card flex min-h-[160px] flex-col gap-3 p-5 transition-colors">
              <div className="flex items-start justify-between gap-3">
                <h4 className="min-w-0 font-bold leading-7">{card.title}</h4>
                <span className="erp-section-action shrink-0 rounded-lg border border-current/20 p-2"><ArrowUpLeft size={17} aria-hidden="true" /></span>
              </div>
              <p className="erp-section-muted flex-1 text-xs leading-6">{card.description}</p>
              <div className="erp-section-action flex items-center justify-between gap-2 text-xs font-semibold">
                <span>{card.label ?? "مشاهده بخش"}</span><ArrowLeft size={16} aria-hidden="true" />
              </div>
            </Link>
          ))}
        </div>
      </section>
      {unavailable.length > 0 && <section aria-label="امکانات بدون مسیر قابل دسترسی" className="space-y-3">
        <h3 className="erp-section-muted text-sm font-bold">سایر امکانات — بدون مسیر قابل دسترسی</h3>
        <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {unavailable.map(card => (
            <div key={card.title} className="erp-section-card flex min-h-[145px] flex-col gap-3 p-5">
              <div className="flex items-start justify-between gap-3">
                <h4 className="font-bold leading-7">{card.title}</h4><Clock3 size={18} className="erp-section-muted shrink-0" aria-hidden="true" />
              </div>
              <p className="erp-section-muted flex-1 text-xs leading-6">{card.description}</p>
              <span className="erp-section-muted text-xs">{card.label ?? "در دسترس نیست"}</span>
            </div>
          ))}
        </div>
      </section>}
    </section>
  );
}
