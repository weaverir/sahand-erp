"use server";
import { revalidatePath } from "next/cache";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { CUSTOMER_VIEW, CustomerDirectoryError } from "@/modules/sales/customer-directory-policy";
import { customerProfileHref } from "@/modules/sales/customer-profile-policy";
import { writeCustomerClassification } from "@/modules/sales/customer-classification-service";

type State = { error: string; success?: string };

export async function saveCustomerClassification(id: string, _previous: State, form: FormData): Promise<State> {
  const user = await requirePagePermission(CUSTOMER_VIEW);
  try {
    const raw: Record<string, unknown> = {};
    for (const key of ["revision", "customerType", "categoryId", "tagIds", "reason"]) {
      const values = form.getAll(key);
      if (values.length !== 1 || typeof values[0] !== "string") throw new CustomerDirectoryError("فرم دسته‌بندی مشتری نامعتبر است.");
      raw[key] = values[0];
    }
    await writeCustomerClassification(user.id, id, raw);
    revalidatePath("/sales/customers");
    revalidatePath(customerProfileHref(id));
    revalidatePath(`${customerProfileHref(id)}/classification`);
    return { error: "", success: "دسته‌بندی و برچسب‌های مشتری ذخیره شد." };
  } catch (error) {
    if (error instanceof CustomerDirectoryError) return { error: error.message };
    return { error: "ذخیره دسته‌بندی مشتری ناموفق بود. دوباره تلاش کنید." };
  }
}
