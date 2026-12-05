"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { CUSTOMER_VIEW, CustomerDirectoryError } from "@/modules/sales/customer-directory-policy";
import { writeBulkCustomerAssignment } from "@/modules/sales/customer-bulk-assignment-service";

export async function saveBulkCustomerAssignment(_previous: { error: string }, form: FormData): Promise<{ error: string }> {
  const user = await requirePagePermission(CUSTOMER_VIEW);
  try {
    const raw: Record<string, unknown> = {};
    for (const key of ["items", "ownerUserId", "reason"]) {
      const values = form.getAll(key);
      if (values.length !== 1 || typeof values[0] !== "string") throw new CustomerDirectoryError("فرم تخصیص گروهی نامعتبر است.", 400);
      raw[key] = values[0];
    }
    await writeBulkCustomerAssignment(user.id, raw);
  } catch (error) {
    if (error instanceof CustomerDirectoryError) return { error: error.message };
    return { error: "تخصیص گروهی انجام نشد. دوباره تلاش کنید." };
  }
  revalidatePath("/sales/customers");
  revalidatePath("/sales/customers/assignments/bulk");
  redirect("/sales/customers?assignment=UNASSIGNED");
}
