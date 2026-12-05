import ErpSectionHome from "@/components/layout/erp-section-home";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { checkPermission } from "@/modules/permissions/access-control";

export default async function AccountingPage() {
  const user=await requirePagePermission("accounting.payroll.view");
  const grant=await checkPermission({userId:user.id,permission:"accounting.sales_settlement.view"});
  const company=await checkPermission({userId:user.id,permission:"accounting.company_profile.view"});
  const cheque=await checkPermission({userId:user.id,permission:"accounting.cheque.view"});
  const statement=await checkPermission({userId:user.id,permission:"accounting.customer_statement.view"});
  const canStatement=statement.allowed&&statement.scopes.includes("ALL")&&!statement.isSystemAdmin;
  const canCheque=cheque.allowed&&cheque.scopes.includes("ALL")&&!cheque.isSystemAdmin;
  const canProfile=company.allowed&&company.scopes.includes("ALL")&&!company.isSystemAdmin;
  const canOpen=grant.allowed&&grant.scopes.includes("ALL")&&!grant.isSystemAdmin;
  return (
    <ErpSectionHome
      title="مرکز حسابداری"
      description="کارتابل مالی فروش؛ پیش‌فاکتورهای نهایی‌شده، دریافت‌ها و تأیید شرایط مالی."
      cards={[
        ...(canOpen&&canStatement?[{title:"طرف حساب‌ها و صورتحساب",description:"فاکتورهای نهایی مشتری، پوشش مالی و چاپ تجمیعی.",href:"/accounting/counterparties"}]:[]),
        ...(canOpen&&canCheque?[{title:"خزانه و مدیریت چک‌ها",description:"چک‌های دریافتی، واگذاری، وصول و سررسیدها.",href:"/accounting/cheques"}]:[]),
        ...(canProfile?[{title:"مشخصات حقوقی فروشنده",description:"شناسه ملی، شماره اقتصادی و ثبت شرکت برای اسناد فروش.",href:"/accounting/company-profile"}]:[]),
        { title: "کارتابل مالی فروش", description: "ثبت واریز، چک، وضعیت وصول و تأیید شرایط مالی؛ بدون ثبت سند دفتر کل.", ...(canOpen?{href:"/accounting/settlements"}:{}) },
        { title: "فاکتور نهایی", description: "پس از تأیید مالی، فروش از پرونده پیش‌فاکتور فاکتور نهایی صادر می‌کند و سفارش را آزاد می‌کند." },
        { title: "بهای تمام‌شده تولید", description: "هزینه مواد مصرفی، ضایعات و تعمیرات؛ پس از تکمیل داده‌های عملیاتی." },
      ]}
    />
  );
}
