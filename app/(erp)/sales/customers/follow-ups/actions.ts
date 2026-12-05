"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { CustomerDirectoryError } from "@/modules/sales/customer-directory-policy";
import { FOLLOW_UP_VIEW } from "@/modules/sales/customer-follow-up-policy";
import { updateCustomerFollowUp } from "@/modules/sales/customer-follow-up-service";

function one(form: FormData, key: string) {
  const values = form.getAll(key);
  if (values.length !== 1 || typeof values[0] !== "string") throw new CustomerDirectoryError("فرم تغییر پیگیری نامعتبر است.");
  return values[0];
}

export async function updateFollowUp(id: string, returnTo: string, _previous: { error: string }, form: FormData): Promise<{ error: string }> {
  const user = await requirePagePermission(FOLLOW_UP_VIEW);
  if (!returnTo.startsWith("/sales/customers/follow-ups") || returnTo.startsWith("//")) return { error: "مسیر بازگشت نامعتبر است." };
  try {
    const raw = {
      action: one(form, "action"),
      expectedVersion: one(form, "expectedVersion"),
      dueOn: one(form, "dueOn"),
      note: one(form, "note"),
    };
    const result = await updateCustomerFollowUp(user.id, id, raw);
    revalidatePath(`/sales/customers/${encodeURIComponent(result.customerId)}/activities`);
  } catch (error) {
    return { error: error instanceof CustomerDirectoryError ? error.message : "ثبت تغییر پیگیری ناموفق بود. دوباره تلاش کنید." };
  }
  revalidatePath("/sales/customers/follow-ups");
  redirect(returnTo);
}
