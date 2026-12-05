"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { CustomerDirectoryError } from "@/modules/sales/customer-directory-policy";
import { OPPORTUNITY_VIEW } from "@/modules/sales/customer-opportunity-policy";
import { saveOpportunity } from "@/modules/sales/customer-opportunity-service";
export async function writeOpportunity(customerId: string, id: string | null, _previous: { error: string }, form: FormData): Promise<{ error: string }> {
  const user = await requirePagePermission(OPPORTUNITY_VIEW);
  try {
    const keys = ["title", "notes", "amount", "probability", "expectedOn", "stage", ...(id ? ["version", "reason", "orderNumber"] : [])];
    const raw = Object.fromEntries(keys.map(key => {
      const values = form.getAll(key);
      if (values.length !== 1 || typeof values[0] !== "string") throw new CustomerDirectoryError("فرم نامعتبر است.");
      return [key, values[0]];
    }));
    await saveOpportunity(user.id, customerId, id, raw);
  } catch (error) { return { error: error instanceof CustomerDirectoryError ? error.message : "ثبت فرصت ناموفق بود." }; }
  revalidatePath("/sales/opportunities");
  revalidatePath(`/sales/customers/${encodeURIComponent(customerId)}/opportunities`);
  redirect(`/sales/customers/${encodeURIComponent(customerId)}/opportunities`);
}
