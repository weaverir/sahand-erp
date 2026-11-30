"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { CUSTOMER_VIEW, CustomerDirectoryError } from "@/modules/sales/customer-directory-policy";
import { customerProfileHref } from "@/modules/sales/customer-profile-policy";
import { writeCustomerAssignment } from "@/modules/sales/customer-assignment-service";
export async function saveAssignment(id: string, _previous: { error: string }, form: FormData): Promise<{ error: string }> {
  const user = await requirePagePermission(CUSTOMER_VIEW);
  let target: string;
  try {
    const raw: Record<string, unknown> = {};
    for (const key of ["revision", "ownerUserId", "shareIds", "reason"]) {
      const values = form.getAll(key);
      if (values.length !== 1 || typeof values[0] !== "string") throw new CustomerDirectoryError("فرم تخصیص نامعتبر است.");
      raw[key] = values[0];
    }
    await writeCustomerAssignment(user.id, id, raw);
    target = customerProfileHref(id);
  } catch (error) {
    if (error instanceof CustomerDirectoryError) return { error: error.message };
    return { error: "ثبت تخصیص ناموفق بود. دوباره تلاش کنید." };
  }
  revalidatePath("/sales/customers");
  revalidatePath(target);
  revalidatePath(`${target}/assignment`);
  redirect(`${target}/assignment`);
}
