"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { CUSTOMER_VIEW, CustomerDirectoryError } from "@/modules/sales/customer-directory-policy";
import { activityFields } from "@/modules/sales/customer-activity-policy";
import { createCustomerActivity } from "@/modules/sales/customer-activity-service";
import { customerProfileHref } from "@/modules/sales/customer-profile-policy";
export async function saveActivity(id: string, _previous: { error: string }, form: FormData): Promise<{ error: string }> {
  const user = await requirePagePermission(CUSTOMER_VIEW);
  try {
    const raw: Record<string, unknown> = {};
    for (const field of activityFields) {
      const values = form.getAll(field);
      if (values.length !== 1 || typeof values[0] !== "string") throw new CustomerDirectoryError("فرم ارتباط نامعتبر است.");
      raw[field] = values[0];
    }
    await createCustomerActivity(user.id, id, raw);
  } catch (error) {
    return { error: error instanceof CustomerDirectoryError ? error.message : "ثبت ارتباط ناموفق بود. دوباره تلاش کنید." };
  }
  const href = customerProfileHref(id);
  revalidatePath(href);
  revalidatePath(`${href}/activities`);
  redirect(`${href}/activities`);
}
