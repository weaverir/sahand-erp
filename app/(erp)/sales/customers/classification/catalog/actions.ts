"use server";
import { revalidatePath } from "next/cache";
import { requirePagePermission } from "@/modules/permissions/page-access";
import { CUSTOMER_VIEW, CustomerDirectoryError } from "@/modules/sales/customer-directory-policy";
import { saveCustomerCategory, saveCustomerTag } from "@/modules/sales/customer-classification-service";

type State = { error: string; success?: string };
function text(form: FormData, key: string) {
  const values = form.getAll(key);
  if (values.length !== 1 || typeof values[0] !== "string") throw new CustomerDirectoryError("فرم فهرست دسته‌بندی نامعتبر است.");
  return values[0];
}
function rawInput(form: FormData, id: string | null) {
  const raw: Record<string, unknown> = {
    name: text(form, "name"),
    description: text(form, "description"),
    colorKey: text(form, "colorKey"),
  };
  if (id) {
    raw.isActive = form.get("isActive") === "on" ? "true" : "false";
    raw.updatedAt = text(form, "updatedAt");
  }
  return raw;
}

export async function saveCategory(_previous: State, form: FormData): Promise<State> {
  const user = await requirePagePermission(CUSTOMER_VIEW);
  try {
    const id = form.get("id");
    if (id !== null && typeof id !== "string") throw new CustomerDirectoryError("شناسه دسته‌بندی نامعتبر است.");
    await saveCustomerCategory(user.id, rawInput(form, id), id || undefined);
    revalidatePath("/sales/customers");
    revalidatePath("/sales/customers/classification/catalog");
    revalidatePath("/sales/customers/classification");
    return { error: "", success: "دسته‌بندی ذخیره شد." };
  } catch (error) {
    if (error instanceof CustomerDirectoryError) return { error: error.message };
    return { error: "ذخیره دسته‌بندی ناموفق بود. دوباره تلاش کنید." };
  }
}

export async function saveTag(_previous: State, form: FormData): Promise<State> {
  const user = await requirePagePermission(CUSTOMER_VIEW);
  try {
    const id = form.get("id");
    if (id !== null && typeof id !== "string") throw new CustomerDirectoryError("شناسه برچسب نامعتبر است.");
    await saveCustomerTag(user.id, rawInput(form, id), id || undefined);
    revalidatePath("/sales/customers");
    revalidatePath("/sales/customers/classification/catalog");
    revalidatePath("/sales/customers/classification");
    return { error: "", success: "برچسب ذخیره شد." };
  } catch (error) {
    if (error instanceof CustomerDirectoryError) return { error: error.message };
    return { error: "ذخیره برچسب ناموفق بود. دوباره تلاش کنید." };
  }
}
