import ErpSectionHome from "@/components/layout/erp-section-home";
import { requirePagePermission } from "@/modules/permissions/page-access";

export default async function AccountingPage() {
  await requirePagePermission("accounting.payroll.view");
  return (
    <ErpSectionHome
      title="مرکز حسابداری"
      description="ساختار اولیه حسابداری با تکیه بر دسترسی‌های موجود. ثبت اسناد مالی و تبادل با سپیدار پس از بررسی API و نسخه نصب‌شده پیاده‌سازی می‌شود."
      cards={[
        { title: "ارتباط با سپیدار", description: "تطبیق کد کالا، مشتری و اسناد مالی؛ هنوز متصل نشده است." },
        { title: "فاکتور و دریافت‌ها", description: "گردش مالی فروش و کنترل وضعیت ثبت اسناد؛ در برنامه توسعه است." },
        { title: "بهای تمام‌شده تولید", description: "هزینه مواد مصرفی، ضایعات و تعمیرات؛ پس از تکمیل داده‌های عملیاتی." },
      ]}
    />
  );
}
