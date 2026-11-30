"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { CUSTOMER_VIEW, CustomerDirectoryError } from "@/modules/sales/customer-directory-policy";
import { customerProfileHref, customerFields } from "@/modules/sales/customer-profile-policy";
import { writeCustomer } from "@/modules/sales/customer-profile-service";
export async function saveCustomer(id: string | null, _previous: { error: string }, form: FormData): Promise<{ error: string }> {
  const user = await requirePagePermission(CUSTOMER_VIEW);
  let target: string;
  try {
    const fields = [...customerFields, id === null ? "code" : "updatedAt"];
    const raw: Record<string, unknown> = {};
    for (const key of fields) {
      const values = form.getAll(key);
      if (values.length !== 1 || typeof values[0] !== "string") throw new CustomerDirectoryError("فرم مشتری نامعتبر است.");
      raw[key] = values[0];
    }
    const result = await writeCustomer(user.id, raw, id ?? undefined);
    target = customerProfileHref(result.id);
  } catch (error) {
    if (error instanceof CustomerDirectoryError) return { error: error.message };
    return { error: "ذخیره اطلاعات ناموفق بود. دوباره تلاش کنید." };
  }
  revalidatePath("/sales/customers");
  revalidatePath(target);
  redirect(target);
}
