
"use client";

import { useEffect, useMemo, useState } from "react";
import { toBomWrite, toDisplayBom, type ApiBom } from "@/modules/mrp/items-bom-ui";
import BomTreePreview from "./bom-tree-preview";
import {
  Search,
  Plus,
  Pencil,
  Trash2,
  RefreshCw,
  Package,
  X,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Filter,
  Boxes,
  Layers3,
  ClipboardList,
  Factory,
  Save,
  CircleDot,
  Cable,
  CircleHelp,
  Copy,
  Sparkles,
  Activity,
} from "lucide-react";
import { toast } from "sonner";

type ItemType =
  | "RAW_MATERIAL"
  | "COMPONENT"
  | "FINISHED_GOOD"
  | "SEMI_FINISHED"
  | "PACKAGING"
  | "CONSUMABLE";

type UnitOfMeasure =
  | "PIECE"
  | "METER"
  | "KILOGRAM"
  | "GRAM"
  | "LITER"
  | "BOX"
  | "ROLL"
  | "SET";

type Item = {
  id: string;
  sku: string;
  name: string;
  description?: string | null;
  itemType: ItemType;
  baseUnit: UnitOfMeasure;
  isActive: boolean;
  createdAt: string;
};

type BomComponent = {
  id: string;
  itemId: string;
  quantity: number;
  unit: UnitOfMeasure;
  wastePercent: number;
  description: string;
  sku?: string;
  name?: string;
};

type Bom = {
  id: string;
  code: string;
  productId: string;
  version: number;
  name: string;
  description: string;
  status: "DRAFT" | "ACTIVE" | "ARCHIVED";
  outputQuantity: number;
  outputUnit: UnitOfMeasure;
  components: BomComponent[];
  createdAt: string;
  updatedAt: string;
};

const itemTypeLabels: Record<ItemType, string> = {
  RAW_MATERIAL: "مواد اولیه",
  COMPONENT: "قطعات",
  FINISHED_GOOD: "محصول نهایی",
  SEMI_FINISHED: "نیمه‌ساخته",
  PACKAGING: "بسته‌بندی",
  CONSUMABLE: "مصرفی",
};

const unitLabels: Record<UnitOfMeasure, string> = {
  PIECE: "عدد",
  METER: "متر",
  KILOGRAM: "کیلوگرم",
  GRAM: "گرم",
  LITER: "لیتر",
  BOX: "جعبه",
  ROLL: "رول",
  SET: "ست",
};

const statusLabels = {
  DRAFT: "پیش‌نویس",
  ACTIVE: "فعال",
  ARCHIVED: "بایگانی",
};

const typeColors: Record<ItemType, string> = {
  RAW_MATERIAL: "bg-amber-500/10 text-amber-600",
  COMPONENT: "bg-blue-500/10 text-blue-600",
  FINISHED_GOOD: "bg-emerald-500/10 text-emerald-600",
  SEMI_FINISHED: "bg-violet-500/10 text-violet-600",
  PACKAGING: "bg-orange-500/10 text-orange-600",
  CONSUMABLE: "bg-slate-500/10 text-slate-500",
};

const inputClass =
  "w-full rounded-2xl border border-slate-200 bg-white/80 px-4 py-3 text-sm text-slate-900 shadow-sm outline-none transition placeholder:text-slate-400 focus:border-indigo-400 focus:ring-4 focus:ring-indigo-500/10 [[data-theme=dark]_&]:border-slate-700 [[data-theme=dark]_&]:bg-slate-900/80 [[data-theme=dark]_&]:text-slate-100";

const cardClass =
  "rounded-[26px] border border-slate-200/80 bg-white/85 shadow-[0_14px_55px_-30px_rgba(15,23,42,.3)] backdrop-blur-xl [[data-theme=dark]_&]:border-slate-700/70 [[data-theme=dark]_&]:bg-slate-900/80";

const buttonPrimary =
  "inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-indigo-600 to-blue-600 px-5 py-3 text-sm font-bold text-white shadow-lg shadow-indigo-500/20 transition hover:-translate-y-0.5 hover:shadow-indigo-500/30 disabled:opacity-50";

function uid() {
  return Math.random().toString(36).slice(2, 10);
}

type ApiResult<T> = { success: boolean; data?: T; error?: string; message?: string };
type ItemList = { items: Item[]; pagination: { page: number; totalPages: number } };
type BomList = { boms: ApiBom[]; pagination: { page: number; totalPages: number } };

async function apiRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin", cache: "no-store", ...init });
  let json: ApiResult<T>;
  try { json = (await response.json()) as ApiResult<T>; }
  catch { throw new Error(`پاسخ API قابل خواندن نیست (HTTP ${response.status}).`); }
  if (!response.ok || !json.success || json.data === undefined) {
    throw new Error(json.error ?? json.message ?? `خطای سرور: ${response.status}`);
  }
  return json.data;
}

async function fetchItems(signal?: AbortSignal): Promise<Item[]> {
  const result: Item[] = [];
  for (let page = 1; page <= 50; page++) {
    const response = await apiRequest<ItemList>(`/api/items?page=${page}&limit=100`, { signal });
    if (!Array.isArray(response.items) || !Number.isInteger(response.pagination?.totalPages)) {
      throw new Error("اطلاعات صفحه‌بندی کالاها معتبر نیست.");
    }
    result.push(...response.items);
    if (page >= response.pagination.totalPages) return result;
  }
  throw new Error("تعداد کالاها از سقف ۵۰۰۰ قلم این صفحه بیشتر است؛ برای جلوگیری از فهرست ناقص، داده نمایش داده نشد.");
}

async function fetchBoms(signal?: AbortSignal): Promise<Bom[]> {
  const result: Bom[] = [];
  for (let page = 1; page <= 50; page++) {
    const response = await apiRequest<BomList>(`/api/production/mrp/boms?page=${page}&limit=100`, { signal });
    if (!Array.isArray(response.boms) || !Number.isInteger(response.pagination?.totalPages)) {
      throw new Error("اطلاعات صفحه‌بندی BOM معتبر نیست.");
    }
    result.push(...response.boms.map(toDisplayBom));
    if (page >= response.pagination.totalPages) return result;
  }
  throw new Error("تعداد BOMها از سقف ۵۰۰۰ نسخه این صفحه بیشتر است؛ برای جلوگیری از فهرست ناقص، داده نمایش داده نشد.");
}

type ItemsPageProps = {
  canViewBom: boolean;
  canCreateItem: boolean;
  canEditItem: boolean;
  canDeactivateItem: boolean;
  canCreateBom: boolean;
  canApproveBom: boolean;
};

export default function ItemsPage({
  canViewBom, canCreateItem, canEditItem, canDeactivateItem, canCreateBom, canApproveBom,
}: ItemsPageProps) {
  const [activeTab, setActiveTab] = useState<"items" | "bom">("items");
  const [items, setItems] = useState<Item[]>([]);
  const [boms, setBoms] = useState<Bom[]>([]);
  const [selectedBomId, setSelectedBomId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [bomLoadError, setBomLoadError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void Promise.allSettled([
      fetchItems(controller.signal),
      canViewBom ? fetchBoms(controller.signal) : Promise.resolve([]),
    ]).then(([catalog, structures]) => {
      if (controller.signal.aborted) return;
      if (catalog.status === "fulfilled") {
        setItems(catalog.value);
        setLoadError("");
      } else {
        setItems([]);
        setLoadError(catalog.reason instanceof Error ? catalog.reason.message : "دریافت کالاها ناموفق بود.");
      }
      if (structures.status === "fulfilled") {
        setBoms(structures.value);
        setBomLoadError("");
        setSelectedBomId((selected) => structures.value.some((bom) => bom.id === selected) ? selected : (structures.value[0]?.id ?? null));
      } else {
        setBoms([]);
        setBomLoadError(structures.reason instanceof Error ? structures.reason.message : "دریافت BOMها ناموفق بود.");
      }
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [canViewBom]);

  async function reload() {
    setLoading(true);
    try {
      const [catalog, structures] = await Promise.allSettled([
        fetchItems(), canViewBom ? fetchBoms() : Promise.resolve([]),
      ]);
      if (catalog.status === "fulfilled") {
        setItems(catalog.value);
        setLoadError("");
      } else {
        setItems([]);
        const message = catalog.reason instanceof Error ? catalog.reason.message : "دریافت کالاها ناموفق بود.";
        setLoadError(message);
        toast.error(message);
      }
      if (structures.status === "fulfilled") {
        setBoms(structures.value);
        setBomLoadError("");
        setSelectedBomId((selected) => structures.value.some((bom) => bom.id === selected) ? selected : (structures.value[0]?.id ?? null));
      } else {
        setBoms([]);
        const message = structures.reason instanceof Error ? structures.reason.message : "دریافت BOMها ناموفق بود.";
        setBomLoadError(message);
        toast.error(message);
      }
    } finally { setLoading(false); }
  }

  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [page, setPage] = useState(1);
  const pageSize = 8;

  const [itemModal, setItemModal] = useState(false);
  const [editingItem, setEditingItem] = useState<Item | null>(null);
  // Both entry points use the same catalog form and API; BOM form stays in memory.
  const [itemModalOrigin, setItemModalOrigin] = useState<"catalog" | "bom-product" | "bom-component">("catalog");
  const [productSearch, setProductSearch] = useState("");
  const [componentSearch, setComponentSearch] = useState("");

  const [itemForm, setItemForm] = useState({
    sku: "",
    name: "",
    description: "",
    itemType: "RAW_MATERIAL" as ItemType,
    baseUnit: "PIECE" as UnitOfMeasure,
  });

  const [bomModal, setBomModal] = useState(false);
  const [editingBom, setEditingBom] = useState<Bom | null>(null);

  const [bomForm, setBomForm] = useState({
    productId: "",
    name: "",
    description: "",
    version: 1,
    outputQuantity: 1,
    outputUnit: "PIECE" as UnitOfMeasure,
    components: [] as BomComponent[],
  });

  const [componentForm, setComponentForm] = useState({
    itemId: "",
    quantity: 1,
    unit: "PIECE" as UnitOfMeasure,
    wastePercent: 0,
    description: "",
  });

  const [showComponentForm, setShowComponentForm] = useState(false);
  const [bomSearch, setBomSearch] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      const matchesSearch =
        item.name.toLowerCase().includes(search.toLowerCase()) ||
        item.sku.toLowerCase().includes(search.toLowerCase());

      const matchesType =
        typeFilter === "ALL" || item.itemType === typeFilter;

      return matchesSearch && matchesType;
    });
  }, [items, search, typeFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize));

  const currentPage = Math.min(page, totalPages);
  const paginatedItems = filteredItems.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  );

  const selectedBom = boms.find((bom) => bom.id === selectedBomId);

  const products = items.filter(
    (item) => (item.itemType === "FINISHED_GOOD" || item.itemType === "SEMI_FINISHED") && item.isActive
  );

  const componentItems = items.filter((item) => item.isActive && item.id !== bomForm.productId);
  const availableComponentItems = componentItems.filter(
    (item) => !bomForm.components.some((part) => part.itemId === item.id)
  );
  const componentMatches = availableComponentItems.filter((item) => {
    const term = componentSearch.trim().toLocaleLowerCase();
    return !term || `${item.sku} ${item.name}`.toLocaleLowerCase().includes(term);
  });
  // The selected option stays in the DOM even when the user filters the list.
  const visibleComponents = componentMatches.slice(0, 100);
  const selectedComponent = availableComponentItems.find((item) => item.id === componentForm.itemId);
  const componentOptions = selectedComponent && !visibleComponents.some((item) => item.id === selectedComponent.id)
    ? [selectedComponent, ...visibleComponents]
    : visibleComponents;
  const matchingProducts = products.filter((item) => {
    const term = productSearch.trim().toLocaleLowerCase();
    return !term || `${item.sku} ${item.name}`.toLocaleLowerCase().includes(term);
  });
  const visibleProducts = matchingProducts.slice(0, 100);
  const selectedProductOption = products.find((item) => item.id === bomForm.productId);
  const productOptions = selectedProductOption && !visibleProducts.some((item) => item.id === selectedProductOption.id)
    ? [selectedProductOption, ...visibleProducts]
    : visibleProducts;
  const duplicateSku = items.find((item) =>
    item.sku.toLocaleLowerCase() === itemForm.sku.trim().toLocaleLowerCase() &&
    item.id !== editingItem?.id
  );

  const filteredBoms = boms.filter((bom) => {
    const product = items.find((item) => item.id === bom.productId);

    return (
      bom.name.toLowerCase().includes(bomSearch.toLowerCase()) ||
      bom.code.toLowerCase().includes(bomSearch.toLowerCase()) ||
      product?.name.toLowerCase().includes(bomSearch.toLowerCase())
    );
  });

  const activeBomCount = boms.filter((b) => b.status === "ACTIVE").length;

  function openCreateItem(origin: "catalog" | "bom-product" | "bom-component" = "catalog") {
    if (!canCreateItem) return toast.error("مجوز ثبت کالا ندارید.");
    setEditingItem(null);
    setItemModalOrigin(origin);
    setItemForm({
      sku: "", name: "", description: "",
      itemType: origin === "bom-product" ? "FINISHED_GOOD" : origin === "bom-component" ? "COMPONENT" : "RAW_MATERIAL",
      baseUnit: "PIECE",
    });
    // Do not stack two dialogs: temporarily hide BOM while retaining its entire draft.
    if (origin !== "catalog") setBomModal(false);
    setItemModal(true);
  }

  function closeItemModal() {
    if (busy) return;
    setItemModal(false);
    if (itemModalOrigin !== "catalog") setBomModal(true);
    setItemModalOrigin("catalog");
  }

  function chooseExistingItem(item: Item) {
    if (itemModalOrigin === "bom-product") {
      if (!item.isActive || !["FINISHED_GOOD", "SEMI_FINISHED"].includes(item.itemType)) {
        return toast.error("این کالا برای محصول خروجی BOM مناسب نیست.");
      }
      setBomForm((prev) => ({ ...prev, productId: item.id, outputQuantity: 1, outputUnit: item.baseUnit }));
    } else if (itemModalOrigin === "bom-component") {
      if (!item.isActive || item.id === bomForm.productId || bomForm.components.some((part) => part.itemId === item.id)) {
        return toast.error("این ماده غیرفعال، تکراری یا خود محصول خروجی است.");
      }
      setComponentForm((prev) => ({ ...prev, itemId: item.id, unit: item.baseUnit }));
      setShowComponentForm(true);
      setComponentSearch("");
    } else return;
    closeItemModal();
  }

  function openEditItem(item: Item) {
    if (!canEditItem) return toast.error("مجوز ویرایش کالا ندارید.");
    setEditingItem(item);
    setItemModalOrigin("catalog");
    setItemForm({
      sku: item.sku, name: item.name, description: item.description || "",
      itemType: item.itemType, baseUnit: item.baseUnit,
    });
    setItemModal(true);
  }

  async function saveItem() {
    if (busy) return;
    if (!itemForm.sku.trim() || !itemForm.name.trim()) {
      toast.error("کد کالا و نام کالا الزامی است");
      return;
    }
    if (duplicateSku) {
      toast.error("این کد کالا قبلاً ثبت شده است؛ از کالای موجود استفاده کنید.");
      return;
    }
    const isInBom = Boolean(editingItem && boms.some((bom) =>
      bom.productId === editingItem.id || bom.components.some((c) => c.itemId === editingItem.id)));
    if (isInBom && editingItem &&
        (editingItem.baseUnit !== itemForm.baseUnit || editingItem.itemType !== itemForm.itemType)) {
      return toast.error("نوع و واحد کالای مرتبط با BOM قابل تغییر نیست.");
    }
    setBusy(true);
    try {
      const payload = {
        sku: itemForm.sku.trim(), name: itemForm.name.trim(),
        description: itemForm.description.trim() || null,
        ...(!isInBom ? { itemType: itemForm.itemType, baseUnit: itemForm.baseUnit } : {}),
      };
      const savedItem = await apiRequest<Item>(editingItem ? `/api/items/${encodeURIComponent(editingItem.id)}` : "/api/items", {
        method: editingItem ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      // Instantly update local catalog so the new item is selectable in an unsaved BOM.
      setItems((prev) => {
        const withoutSaved = prev.filter((item) => item.id !== savedItem.id);
        return [...withoutSaved, savedItem];
      });
      if (!editingItem && itemModalOrigin === "bom-product") {
        setBomForm((prev) => ({
          ...prev, productId: savedItem.id, outputUnit: savedItem.baseUnit, outputQuantity: 1,
        }));
        setProductSearch("");
      } else if (!editingItem && itemModalOrigin === "bom-component") {
        setComponentForm((prev) => ({ ...prev, itemId: savedItem.id, unit: savedItem.baseUnit }));
        setComponentSearch("");
        setShowComponentForm(true);
      }
      setItemModal(false);
      if (itemModalOrigin !== "catalog") {
        setBomModal(true);
        toast.success("کالا ثبت و در فرم BOM انتخاب شد؛ تغییرات BOM را جداگانه ذخیره کنید.");
      } else {
        toast.success(editingItem ? "کالا در دیتابیس ویرایش شد." : "کالا در دیتابیس ثبت شد.");
        await reload();
      }
      setItemModalOrigin("catalog");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "ثبت کالا ناموفق بود.");
    } finally { setBusy(false); }
  }

  async function deactivateItem(id: string) {
    if (busy || !canDeactivateItem) return;
    const used = boms.some((bom) =>
      bom.productId === id || bom.components.some((component) => component.itemId === id));
    if (!canViewBom || used) {
      toast.error("برای غیرفعال‌سازی باید دسترسی BOM داشته باشید و کالا در هیچ ساختاری استفاده نشده باشد.");
      setConfirmDelete(null);
      return;
    }
    setBusy(true);
    try {
      await apiRequest<Item>(`/api/items/${encodeURIComponent(id)}`, { method: "DELETE" });
      setConfirmDelete(null);
      toast.success("کالا در دیتابیس غیرفعال شد.");
      await reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "غیرفعال‌سازی ناموفق بود.");
    } finally { setBusy(false); }
  }

  function openCreateBom() {
    if (!canViewBom || !canCreateBom) return toast.error("مجوز ایجاد BOM ندارید.");
    setEditingBom(null);
    setBomForm({
      productId: products[0]?.id || "", name: "", description: "",
      version: 1, outputQuantity: 1, outputUnit: products[0]?.baseUnit || "PIECE",
      components: [],
    });
    setShowComponentForm(false);
    setProductSearch("");
    setComponentSearch("");
    setBomModal(true);
  }

  function openEditBom(bom: Bom) {
    if (!canCreateBom || bom.status !== "DRAFT") {
      return toast.info("فقط پیش‌نویس قابل ویرایش است؛ نسخه تأییدشده تغییر نمی‌کند.");
    }
    setEditingBom(bom);
    setBomForm({
      productId: bom.productId, name: bom.name, description: bom.description,
      version: bom.version, outputQuantity: 1, outputUnit: bom.outputUnit,
      components: bom.components.map((component) => ({ ...component })),
    });
    setShowComponentForm(false);
    setProductSearch("");
    setComponentSearch("");
    setBomModal(true);
  }

  function addComponent() {
    if (!componentForm.itemId || !Number.isFinite(componentForm.quantity) || componentForm.quantity <= 0) {
      toast.error("قطعه و مقدار مصرف معتبر را مشخص کنید.");
      return;
    }
    const pickedItem = getItem(componentForm.itemId);
    if (!pickedItem?.isActive || pickedItem.id === bomForm.productId) {
      toast.error("ماده انتخاب‌شده معتبر نیست.");
      return;
    }
    if (["PIECE", "BOX", "ROLL", "SET"].includes(pickedItem.baseUnit) && !Number.isInteger(componentForm.quantity)) {
      toast.error("مقدار مصرف اقلام شمارشی باید عدد صحیح باشد.");
      return;
    }
    if (!Number.isFinite(componentForm.wastePercent) || componentForm.wastePercent < 0 || componentForm.wastePercent > 100) {
      toast.error("درصد ضایعات باید بین صفر تا صد باشد.");
      return;
    }

    if (
      bomForm.components.some(
        (component) => component.itemId === componentForm.itemId
      )
    ) {
      toast.error("این کالا قبلاً به BOM اضافه شده است");
      return;
    }

    setBomForm((prev) => ({
      ...prev,
      components: [
        ...prev.components,
        {
          ...componentForm,
          id: uid(),
        },
      ],
    }));

    setComponentForm({
      itemId: "",
      quantity: 1,
      unit: "PIECE",
      wastePercent: 0,
      description: "",
    });

    setShowComponentForm(false);
    setComponentSearch("");
    toast.success("ماده به ساختار اضافه شد");
  }

  function removeComponent(id: string) {
    setBomForm((prev) => ({
      ...prev,
      components: prev.components.filter((c) => c.id !== id),
    }));
  }

  async function saveBom() {
    if (busy || !canCreateBom) return;
    setBusy(true);
    try {
      const body = toBomWrite(bomForm, items);
      if (editingBom && editingBom.status !== "DRAFT") throw new Error("فقط پیش‌نویس قابل ویرایش است.");
      const result = await apiRequest<{ id: string }>(
        editingBom ? `/api/production/mrp/boms/${encodeURIComponent(editingBom.id)}` : "/api/production/mrp/boms",
        {
          method: editingBom ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(editingBom ? { ...body, expectedUpdatedAt: editingBom.updatedAt } : body),
        }
      );
      setBomModal(false);
      toast.success(editingBom ? "پیش‌نویس در دیتابیس ویرایش شد." : "پیش‌نویس BOM در دیتابیس ثبت شد.");
      await reload();
      setSelectedBomId(result.id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "ذخیره BOM ناموفق بود.");
    } finally { setBusy(false); }
  }

  async function changeBomStatus(bom: Bom) {
    if (busy || !canApproveBom) return;
    if (bom.status !== "DRAFT") return toast.info("نسخه تأییدشده قابل بازگشت به پیش‌نویس نیست.");
    setBusy(true);
    try {
      await apiRequest<{ id: string }>(`/api/production/mrp/boms/${encodeURIComponent(bom.id)}/approve`, { method: "POST" });
      toast.success("ساختار BOM تأیید و فعال شد.");
      await reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "تأیید BOM ناموفق بود.");
    } finally { setBusy(false); }
  }

  async function duplicateBom(bom: Bom) {
    if (busy || !canCreateBom) return;
    setBusy(true);
    try {
      const body = toBomWrite({
        productId: bom.productId,
        name: `${bom.name} - نسخه جدید`,
        description: bom.description,
        outputQuantity: 1,
        outputUnit: bom.outputUnit,
        components: bom.components,
      }, items);
      const result = await apiRequest<{ id: string }>("/api/production/mrp/boms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      toast.success("نسخه جدید به‌صورت پیش‌نویس ثبت شد.");
      await reload();
      setSelectedBomId(result.id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "تکثیر BOM ناموفق بود.");
    } finally { setBusy(false); }
  }

  async function deleteBom(id: string) {
    if (busy || !canCreateBom) return;
    const bom = boms.find((item) => item.id === id);
    if (!bom || bom.status !== "DRAFT") {
      return toast.error("فقط پیش‌نویس را می‌توان بایگانی کرد؛ نسخه تأییدشده باید حفظ شود.");
    }
    setBusy(true);
    try {
      await apiRequest<{ id: string }>(`/api/production/mrp/boms/${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expectedUpdatedAt: bom.updatedAt }),
      });
      setConfirmDelete(null);
      toast.success("پیش‌نویس بدون حذف سابقه بایگانی شد.");
      await reload();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "بایگانی BOM ناموفق بود.");
    } finally { setBusy(false); }
  }

  function getItem(id: string) {
    return items.find((item) => item.id === id);
  }

  function formatNumber(value: number) {
    return new Intl.NumberFormat("fa-IR", {
      maximumFractionDigits: 3,
    }).format(value);
  }

  return (
    <main
      dir="rtl"
      className="min-h-screen space-y-6 bg-gradient-to-b from-slate-50 via-indigo-50/30 to-slate-50 p-3 text-slate-900 sm:p-5 lg:p-7 [[data-theme=dark]_&]:from-slate-950 [[data-theme=dark]_&]:via-slate-900 [[data-theme=dark]_&]:to-slate-950 [[data-theme=dark]_&]:text-slate-100"
    >
      {/* Command center */}
      <header className="relative isolate overflow-hidden rounded-[30px] bg-gradient-to-bl from-[#101c49] via-[#1e3278] to-[#3648a3] px-5 py-7 text-white shadow-2xl shadow-indigo-900/20 sm:px-8 sm:py-9">
        <div className="pointer-events-none absolute -left-12 -top-28 h-72 w-72 rounded-full bg-cyan-400/20 blur-3xl" />
        <div className="pointer-events-none absolute bottom-0 right-1/3 h-44 w-44 rounded-full bg-violet-400/20 blur-3xl" />
        <div className="relative flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
          <div className="max-w-2xl">
            <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs text-indigo-100 backdrop-blur">
              <Sparkles size={14} /> مرکز مدیریت داده‌های تولید <span className="mx-1 text-white/30">/</span> کالا و BOM
            </div>
            <h1 className="text-2xl font-black tracking-tight sm:text-3xl lg:text-4xl">کالاها و ساختار محصول</h1>
            <p className="mt-3 max-w-xl text-sm leading-7 text-indigo-100/85">مدیریت یکپارچه اقلام، مواد اولیه و فرمول ساخت محصولات؛ از تعریف کالا تا کنترل نسخه‌های BOM.</p>
            <div className="mt-5 flex flex-wrap gap-2 text-xs text-indigo-100">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-2"><Activity size={14} /> {formatNumber(items.filter(x => x.isActive).length)} کالای فعال</span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-2"><Layers3 size={14} /> {formatNumber(boms.length)} ساختار ثبت‌شده</span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/15 px-3 py-2 text-amber-100"><CircleHelp size={14} /> متصل به اطلاعات واقعی ERP</span>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <button type="button" onClick={() => void reload()} disabled={loading || busy} className="inline-flex items-center gap-2 rounded-2xl border border-white/25 bg-white/10 px-4 py-3 text-sm font-semibold text-white transition hover:bg-white/20"><RefreshCw size={16} /> بروزرسانی</button>
            {canCreateItem && (
              <button type="button" onClick={() => openCreateItem()} disabled={busy || loading || !!loadError} className="inline-flex items-center gap-2 rounded-2xl bg-white px-5 py-3 text-sm font-bold text-indigo-800 shadow-lg transition hover:bg-indigo-50 disabled:opacity-50"><Plus size={18} /> افزودن کالا</button>
            )}
            {activeTab === "bom" && canCreateBom && (
              <button type="button" onClick={openCreateBom} disabled={busy || loading || !!bomLoadError || !!loadError} className="inline-flex items-center gap-2 rounded-2xl border border-white/25 bg-white/10 px-4 py-3 text-sm font-semibold text-white transition hover:bg-white/20 disabled:opacity-50"><Layers3 size={17} /> ساختار BOM جدید</button>
            )}
          </div>
        </div>
      </header>

      {loading && <div role="status" className={`${cardClass} flex items-center gap-2 p-4 text-sm`}><Loader2 size={17} className="animate-spin" /> در حال دریافت اطلاعات واقعی...</div>}
      {loadError && <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-600">{loadError} <button className="mr-3 underline" onClick={() => void reload()}>تلاش مجدد</button></div>}
      {bomLoadError && <div role="alert" className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-700">خطا در دریافت BOM: {bomLoadError} <button className="mr-3 underline" onClick={() => void reload()}>تلاش مجدد</button></div>}
      {!canViewBom && <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-700">برای نمایش ساختارهای BOM، مجوز مشاهده سراسری کالا و دستور تولید لازم است. بانک کالا مستقل قابل مشاهده است.</div>}
      {/* Stats */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          title="کل کالاها"
          value={items.length}
          icon={<Package size={21} />}
          color="blue"
        />

        <StatCard
          title="مواد و قطعات"
          value={
            items.filter(
              (item) =>
                item.itemType === "RAW_MATERIAL" ||
                item.itemType === "COMPONENT"
            ).length
          }
          icon={<Boxes size={21} />}
          color="amber"
        />

        <StatCard
          title="محصولات تولیدی"
          value={products.length}
          icon={<Cable size={21} />}
          color="emerald"
        />

        <StatCard
          title="ساختارهای فعال BOM"
          value={activeBomCount}
          icon={<Layers3 size={21} />}
          color="violet"
        />
      </div>

      {/* Tabs */}
      <div className={`${cardClass} flex flex-wrap gap-2 p-2.5`}>
        <button
          onClick={() => setActiveTab("items")}
          className={`flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-medium transition md:flex-none ${
            activeTab === "items"
              ? "bg-indigo-600 text-white shadow-lg shadow-indigo-500/20"
              : "text-slate-500 hover:bg-indigo-50 [[data-theme=dark]_&]:text-slate-300 [[data-theme=dark]_&]:hover:bg-slate-800"
          }`}
        >
          <Package size={17} />
          بانک اطلاعات کالاها
        </button>

        <button
          onClick={() => { if (!canViewBom) { toast.error("مجوز مشاهده BOM ندارید."); return; } setActiveTab("bom"); }}
          className={`flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-medium transition md:flex-none ${
            activeTab === "bom"
              ? "bg-indigo-600 text-white shadow-lg shadow-indigo-500/20"
              : "text-slate-500 hover:bg-indigo-50 [[data-theme=dark]_&]:text-slate-300 [[data-theme=dark]_&]:hover:bg-slate-800"
          }`}
        >
          <Layers3 size={17} />
          ساختار BOM
          <span className="rounded-lg bg-black/10 px-2 py-0.5 text-xs">
            {boms.length}
          </span>
        </button>
      </div>

      {/* ITEMS TAB */}
      {activeTab === "items" && (
        <section className={`${cardClass} overflow-hidden`}>
          <div className="flex flex-col justify-between gap-3 border-b border-[var(--border)] p-4 md:flex-row md:items-center">
            <div>
              <h2 className="font-semibold">لیست کالاها</h2>
              <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                مدیریت مواد اولیه، قطعات، محصولات و اقلام مصرفی
              </p>
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              {canCreateItem && (
                <button type="button" onClick={() => openCreateItem()} disabled={busy || loading || !!loadError} className={`${buttonPrimary} whitespace-nowrap`}><Plus size={16} /> افزودن کالا</button>
              )}
              <div className="relative">
                <Search
                  size={17}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)]"
                />
                <input
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="جست‌وجوی نام یا کد کالا..."
                  className={`${inputClass} pr-10 sm:w-64`}
                />
              </div>

              <div className="relative">
                <Filter
                  size={16}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)]"
                />
                <select
                  value={typeFilter}
                  onChange={(e) => {
                    setTypeFilter(e.target.value);
                    setPage(1);
                  }}
                  className={`${inputClass} pr-9 sm:w-48`}
                >
                  <option value="ALL">همه دسته‌بندی‌ها</option>
                  {Object.entries(itemTypeLabels).map(([key, value]) => (
                    <option key={key} value={key}>
                      {value}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[750px] text-right text-sm">
              <thead className="bg-indigo-50/80 text-xs text-slate-500 [[data-theme=dark]_&]:bg-slate-800/80 [[data-theme=dark]_&]:text-slate-300">
                <tr>
                  <th className="px-5 py-4 font-medium">کد کالا</th>
                  <th className="px-5 py-4 font-medium">نام کالا</th>
                  <th className="px-5 py-4 font-medium">دسته‌بندی</th>
                  <th className="px-5 py-4 font-medium">واحد</th>
                  <th className="px-5 py-4 font-medium">وضعیت</th>
                  <th className="px-5 py-4 font-medium">عملیات</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-[var(--border)]">
                {paginatedItems.map((item) => (
                  <tr
                    key={item.id}
                    className="transition hover:bg-indigo-50/50 [[data-theme=dark]_&]:hover:bg-slate-800/50"
                  >
                    <td className="px-5 py-4 font-mono text-xs font-semibold">
                      {item.sku}
                    </td>

                    <td className="px-5 py-4">
                      <div className="font-medium">{item.name}</div>
                      {item.description && (
                        <div className="mt-1 text-xs text-[var(--muted-foreground)]">
                          {item.description}
                        </div>
                      )}
                    </td>

                    <td className="px-5 py-4">
                      <span
                        className={`rounded-lg px-2.5 py-1.5 text-xs font-medium ${typeColors[item.itemType]}`}
                      >
                        {itemTypeLabels[item.itemType]}
                      </span>
                    </td>

                    <td className="px-5 py-4 text-[var(--muted-foreground)]">
                      {unitLabels[item.baseUnit]}
                    </td>

                    <td className="px-5 py-4">
                      <span
                        className={`inline-flex items-center gap-1.5 text-xs ${
                          item.isActive
                            ? "text-emerald-600"
                            : "text-slate-500"
                        }`}
                      >
                        <CircleDot size={13} />
                        {item.isActive ? "فعال" : "غیرفعال"}
                      </span>
                    </td>

                    <td className="px-5 py-4">
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => openEditItem(item)} disabled={!canEditItem || busy}
                          className="rounded-lg p-2 text-blue-600 transition hover:bg-blue-500/10"
                          title="ویرایش"
                        >
                          <Pencil size={16} />
                        </button>

                        {item.isActive && (
                          <button
                            onClick={() => setConfirmDelete(item.id)} disabled={!canDeactivateItem || !canViewBom || busy}
                            className="rounded-lg p-2 text-red-500 transition hover:bg-red-500/10"
                            title="غیرفعال‌سازی"
                          >
                            <Trash2 size={16} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}

                {paginatedItems.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-5 py-16 text-center">
                      <Package
                        size={35}
                        className="mx-auto mb-3 text-[var(--muted-foreground)]"
                      />
                      <p className="font-medium">{items.length === 0 ? "هنوز کالایی ثبت نشده است" : "کالایی مطابق جست‌وجو پیدا نشد"}</p>
                      <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                        {items.length === 0 ? "برای شروع، اولین کالای واقعی را ثبت کنید." : "عبارت جست‌وجو یا فیلتر را تغییر دهید."}
                      </p>
                      {canCreateItem && items.length === 0 && !loadError && (
                        <button type="button" onClick={() => openCreateItem()} disabled={busy} className={`${buttonPrimary} mt-4`}><Plus size={15} /> ثبت اولین کالا</button>
                      )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between border-t border-[var(--border)] p-4 text-xs text-[var(--muted-foreground)]">
            <span>
              نمایش {paginatedItems.length} از {filteredItems.length} کالا
            </span>

            <div className="flex items-center gap-2">
              <button
                disabled={currentPage <= 1}
                onClick={() => setPage((p) => Math.max(1, Math.min(p, totalPages) - 1))}
                className="rounded-lg border border-[var(--border)] p-2 disabled:opacity-30"
              >
                <ChevronRight size={16} />
              </button>

              <span>
                صفحه {formatNumber(currentPage)} از {formatNumber(totalPages)}
              </span>

              <button
                disabled={currentPage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="rounded-lg border border-[var(--border)] p-2 disabled:opacity-30"
              >
                <ChevronLeft size={16} />
              </button>
            </div>
          </div>
        </section>
      )}

      {/* BOM TAB */}
      {activeTab === "bom" && (
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[340px_minmax(0,1fr)]">
          {/* BOM List */}
          <aside className={`${cardClass} overflow-hidden`}>
            <div className="border-b border-[var(--border)] p-4">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h2 className="font-semibold">ساختارهای محصول</h2>
                  <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                    لیست BOMهای تعریف‌شده
                  </p>
                </div>

                <button
                  onClick={openCreateBom}
                  className="rounded-xl bg-blue-600 p-2 text-white transition hover:bg-blue-700"
                  title="ساختار جدید"
                >
                  <Plus size={17} />
                </button>
              </div>

              {products.length === 0 && canCreateItem && canCreateBom && (
                <button type="button" onClick={() => openCreateItem("bom-product")} disabled={busy || loading} className="mb-3 flex w-full items-center justify-center gap-2 rounded-xl border border-indigo-500/25 bg-indigo-500/5 px-3 py-2 text-xs font-semibold text-indigo-600 hover:bg-indigo-500/10"><Plus size={15}/> ابتدا محصول تولیدی را تعریف کنید</button>
              )}
              <div className="relative">
                <Search
                  size={16}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--muted-foreground)]"
                />
                <input
                  value={bomSearch}
                  onChange={(e) => setBomSearch(e.target.value)}
                  placeholder="جست‌وجوی ساختار..."
                  className={`${inputClass} pr-9`}
                />
              </div>
            </div>

            <div className="max-h-[620px] space-y-2 overflow-y-auto p-3">
              {filteredBoms.map((bom) => {
                const product = getItem(bom.productId);
                const selected = selectedBomId === bom.id;

                return (
                  <button
                    key={bom.id}
                    onClick={() => setSelectedBomId(bom.id)}
                    className={`w-full rounded-xl border p-3 text-right transition ${
                      selected
                        ? "border-blue-500 bg-blue-500/5"
                        : "border-[var(--border)] hover:bg-[var(--muted)]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">
                          {bom.name}
                        </p>

                        <p className="mt-1 font-mono text-[10px] text-[var(--muted-foreground)]">
                          {bom.code}
                        </p>
                      </div>

                      <span
                        className={`shrink-0 rounded-md px-2 py-1 text-[10px] ${
                          bom.status === "ACTIVE"
                            ? "bg-emerald-500/10 text-emerald-600"
                            : "bg-amber-500/10 text-amber-600"
                        }`}
                      >
                        {statusLabels[bom.status]}
                      </span>
                    </div>

                    <div className="mt-3 flex items-center justify-between text-xs text-[var(--muted-foreground)]">
                      <span>{product?.name || "محصول نامشخص"}</span>
                      <span>نسخه {formatNumber(bom.version)}</span>
                    </div>

                    <div className="mt-2 flex items-center gap-1.5 text-xs text-[var(--muted-foreground)]">
                      <Boxes size={13} />
                      {formatNumber(bom.components.length)} قلم مواد
                    </div>
                  </button>
                );
              })}

              {filteredBoms.length === 0 && (
                <div className="py-12 text-center text-sm text-[var(--muted-foreground)]">
                  ساختاری پیدا نشد
                </div>
              )}
            </div>
          </aside>

          {/* BOM Detail */}
          <section className={`${cardClass} min-w-0 overflow-hidden`}>
            {selectedBom ? (
              <>
                <div className="flex flex-col justify-between gap-4 border-b border-[var(--border)] p-5 lg:flex-row lg:items-center">
                  <div>
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      <span className="rounded-lg bg-blue-500/10 px-2.5 py-1 text-xs font-semibold text-blue-600">
                        {selectedBom.code}
                      </span>

                      <span
                        className={`rounded-lg px-2.5 py-1 text-xs ${
                          selectedBom.status === "ACTIVE"
                            ? "bg-emerald-500/10 text-emerald-600"
                            : "bg-amber-500/10 text-amber-600"
                        }`}
                      >
                        {statusLabels[selectedBom.status]}
                      </span>
                    </div>

                    <h2 className="text-lg font-bold">
                      {selectedBom.name}
                    </h2>

                    <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                      {selectedBom.description || "بدون توضیحات"}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={() => void duplicateBom(selectedBom)} disabled={!canCreateBom || busy}
                      className="rounded-xl border border-[var(--border)] p-2.5 transition hover:bg-[var(--muted)]"
                      title="ایجاد نسخه جدید"
                    >
                      <Copy size={16} />
                    </button>

                    <button
                      onClick={() => openEditBom(selectedBom)} disabled={!canCreateBom || selectedBom.status !== "DRAFT" || busy}
                      className="rounded-xl border border-[var(--border)] p-2.5 text-blue-600 transition hover:bg-blue-500/10"
                      title="ویرایش"
                    >
                      <Pencil size={16} />
                    </button>

                    <button
                      onClick={() => void changeBomStatus(selectedBom)} disabled={!canApproveBom || selectedBom.status !== "DRAFT" || busy}
                      className={`rounded-xl px-3 py-2 text-xs font-medium transition ${
                        selectedBom.status === "ACTIVE"
                          ? "border border-amber-500/30 text-amber-600 hover:bg-amber-500/10"
                          : "bg-emerald-600 text-white hover:bg-emerald-700"
                      }`}
                    >
                      {selectedBom.status === "DRAFT" ? "تأیید BOM" : selectedBom.status === "ACTIVE" ? "تأییدشده" : "بایگانی"}
                    </button>

                    <button
                      onClick={() => setConfirmDelete(selectedBom.id)} disabled={!canCreateBom || selectedBom.status !== "DRAFT" || busy}
                      className="rounded-xl border border-red-500/20 p-2.5 text-red-500 transition hover:bg-red-500/10"
                      title="بایگانی پیش‌نویس"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>

                {/* Product Summary */}
                <div className="grid grid-cols-2 gap-3 border-b border-[var(--border)] p-5 md:grid-cols-4">
                  <InfoBox
                    label="محصول خروجی"
                    value={getItem(selectedBom.productId)?.name || "-"}
                    icon={<Package size={17} />}
                  />

                  <InfoBox
                    label="مقدار خروجی"
                    value={`${formatNumber(selectedBom.outputQuantity)} ${unitLabels[selectedBom.outputUnit]}`}
                    icon={<Factory size={17} />}
                  />

                  <InfoBox
                    label="نسخه ساختار"
                    value={formatNumber(selectedBom.version)}
                    icon={<Layers3 size={17} />}
                  />

                  <InfoBox
                    label="تعداد اقلام"
                    value={formatNumber(selectedBom.components.length)}
                    icon={<Boxes size={17} />}
                  />
                </div>

                {/* Components */}
                <div className="p-5">
                  <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                    <div>
                      <h3 className="font-semibold">
                        مواد و قطعات موردنیاز
                      </h3>
                      <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                        اقلام مصرفی برای تولید هر واحد محصول
                      </p>
                    </div>

                    <button
                      onClick={() => openEditBom(selectedBom)} disabled={!canCreateBom || selectedBom.status !== "DRAFT" || busy}
                      className={buttonPrimary}
                    >
                      <Pencil size={15} />
                      ویرایش اقلام
                    </button>
                  </div>

                  <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
                    <table className="w-full min-w-[650px] text-right text-sm">
                      <thead className="bg-indigo-50/80 text-xs text-slate-500 [[data-theme=dark]_&]:bg-slate-800/80 [[data-theme=dark]_&]:text-slate-300">
                        <tr>
                          <th className="px-4 py-3">ردیف</th>
                          <th className="px-4 py-3">کد کالا</th>
                          <th className="px-4 py-3">نام ماده / قطعه</th>
                          <th className="px-4 py-3">مقدار مصرف</th>
                          <th className="px-4 py-3">ضایعات ٪</th>
                          <th className="px-4 py-3">مصرف کل</th>
                        </tr>
                      </thead>

                      <tbody className="divide-y divide-[var(--border)]">
                        {selectedBom.components.map((component, index) => {
                          const item = getItem(component.itemId);

                          const total =
                            component.quantity *
                            (1 + component.wastePercent / 100);

                          return (
                            <tr
                              key={component.id}
                              className="hover:bg-indigo-50/50 [[data-theme=dark]_&]:hover:bg-slate-800/50"
                            >
                              <td className="px-4 py-3 text-xs text-[var(--muted-foreground)]">
                                {formatNumber(index + 1)}
                              </td>

                              <td className="px-4 py-3 font-mono text-xs">
                                {item?.sku || component.sku || "-"}
                              </td>

                              <td className="px-4 py-3">
                                <div className="font-medium">
                                  {item?.name || component.name || "کالای غیرفعال"}
                                </div>
                                <div className="mt-1 text-xs text-[var(--muted-foreground)]">
                                  {component.description}
                                </div>
                              </td>

                              <td className="px-4 py-3">
                                {formatNumber(component.quantity)}{" "}
                                {unitLabels[component.unit]}
                              </td>

                              <td className="px-4 py-3">
                                <span className="rounded-md bg-amber-500/10 px-2 py-1 text-xs text-amber-600">
                                  {formatNumber(component.wastePercent)}%
                                </span>
                              </td>

                              <td className="px-4 py-3 font-semibold text-blue-600">
                                {formatNumber(total)}{" "}
                                {unitLabels[component.unit]}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  <BomTreePreview selectedBom={selectedBom} boms={boms} items={items} />

                  <div className="mt-5 rounded-xl border border-blue-500/20 bg-blue-500/5 p-4">
                    <div className="flex items-start gap-3">
                      <CircleHelp
                        size={19}
                        className="mt-0.5 shrink-0 text-blue-600"
                      />

                      <div>
                        <p className="text-sm font-semibold">
                          نکته درباره محاسبات BOM
                        </p>
                        <p className="mt-1 text-xs leading-6 text-[var(--muted-foreground)]">
                          مقدار مصرف کل با درنظرگرفتن درصد ضایعات محاسبه
                          می‌شود. این اطلاعات مبنای محاسبه نیاز مواد اولیه
                          در برنامه‌ریزی تولید خواهد بود.
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <div className="flex min-h-[450px] flex-col items-center justify-center p-8 text-center">
                <div className="mb-4 rounded-2xl bg-blue-500/10 p-5 text-blue-600">
                  <Layers3 size={35} />
                </div>

                <h3 className="font-semibold">
                  ساختاری انتخاب نشده است
                </h3>

                <p className="mt-2 max-w-sm text-sm leading-6 text-[var(--muted-foreground)]">
                  از فهرست سمت راست یک ساختار را انتخاب کنید یا ساختار
                  جدیدی برای محصولات خود تعریف کنید.
                </p>

                <button
                  onClick={openCreateBom}
                  className={`${buttonPrimary} mt-5`}
                >
                  <Plus size={16} />
                  ایجاد ساختار BOM
                </button>
              </div>
            )}
          </section>
        </div>
      )}

      {/* ITEM MODAL */}
      {itemModal && (
        <Modal
          title={editingItem ? "ویرایش کالا" : itemModalOrigin === "catalog" ? "تعریف کالای جدید" : "تعریف کالا از داخل BOM"}
          onClose={closeItemModal}
        >
          <div className="space-y-4">
            {itemModalOrigin !== "catalog" && (
              <div className="flex items-start gap-2 rounded-2xl border border-indigo-500/20 bg-indigo-500/5 p-3 text-xs leading-6 text-indigo-700 [[data-theme=dark]_&]:text-indigo-300">
                <Layers3 size={18} className="mt-0.5 shrink-0" />
                کالا را اینجا ثبت کنید؛ پس از ذخیره به فرم BOM برمی‌گردید و کالا خودکار انتخاب می‌شود. اطلاعات واردشده BOM از بین نمی‌روند.
              </div>
            )}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="کد کالا *">
                <input
                  className={inputClass}
                  value={itemForm.sku}
                  autoFocus
                  maxLength={80}
                  onChange={(e) =>
                    setItemForm({ ...itemForm, sku: e.target.value })
                  }
                  placeholder="مثلاً CBL-001"
                />
              </Field>

              <Field label="نام کالا *">
                <input
                  className={inputClass}
                  value={itemForm.name}
                  maxLength={200}
                  onChange={(e) =>
                    setItemForm({ ...itemForm, name: e.target.value })
                  }
                  placeholder="نام کالا"
                />
              </Field>

              <Field label="نوع کالا">
                <select
                  className={inputClass}
                  value={itemForm.itemType}
                  disabled={Boolean(editingItem && boms.some((bom) => bom.productId === editingItem.id || bom.components.some((c) => c.itemId === editingItem.id)))}
                  onChange={(e) =>
                    setItemForm({
                      ...itemForm,
                      itemType: e.target.value as ItemType,
                    })
                  }
                >
                  {Object.entries(itemTypeLabels).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </Field>

              <Field label="واحد پایه">
                <select
                  className={inputClass}
                  value={itemForm.baseUnit}
                  disabled={Boolean(editingItem && boms.some((bom) => bom.productId === editingItem.id || bom.components.some((c) => c.itemId === editingItem.id)))}
                  onChange={(e) =>
                    setItemForm({
                      ...itemForm,
                      baseUnit: e.target.value as UnitOfMeasure,
                    })
                  }
                >
                  {Object.entries(unitLabels).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>

            {duplicateSku && (
              <div role="alert" className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 [[data-theme=dark]_&]:text-amber-300">
                <p className="font-bold">کد {duplicateSku.sku} از قبل برای «{duplicateSku.name}» ثبت شده است.</p>
                {itemModalOrigin !== "catalog" && (
                  <button type="button" onClick={() => chooseExistingItem(duplicateSku)} disabled={busy} className="mt-2 rounded-lg border border-amber-500/40 px-3 py-1.5 font-semibold hover:bg-amber-500/10">انتخاب همین کالا در BOM</button>
                )}
              </div>
            )}
            <p className="text-xs leading-6 text-[var(--muted-foreground)]">واحد پایه را مطابق مصرف واقعی کالا انتخاب کنید؛ مثلاً سیم «متر» و کانکتور «عدد». بعد از استفاده کالا در BOM، تغییر واحد محدود می‌شود.</p>
            <Field label="توضیحات">
              <textarea
                className={inputClass}
                rows={3}
                value={itemForm.description}
                onChange={(e) =>
                  setItemForm({
                    ...itemForm,
                    description: e.target.value,
                  })
                }
                placeholder="توضیحات تکمیلی کالا..."
              />
            </Field>

            <div className="flex justify-end gap-2 border-t border-[var(--border)] pt-4">
              <button
                onClick={closeItemModal}
                disabled={busy}
                className="rounded-xl border border-[var(--border)] px-4 py-2.5 text-sm disabled:opacity-50"
              >
                {itemModalOrigin === "catalog" ? "انصراف" : "بازگشت به BOM"}
              </button>

              <button onClick={() => void saveItem()} disabled={busy || !!duplicateSku || !itemForm.name.trim() || !itemForm.sku.trim()} className={buttonPrimary}>
                {busy ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                {itemModalOrigin === "catalog" ? "ذخیره کالا" : "ذخیره و انتخاب در BOM"}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* BOM MODAL */}
      {bomModal && (
        <Modal
          title={
            editingBom
              ? "ویرایش ساختار BOM"
              : "تعریف ساختار BOM جدید"
          }
          onClose={() => { if (!busy) setBomModal(false); }}
          wide
        >
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-2 rounded-2xl border border-indigo-500/20 bg-indigo-500/5 p-3 text-xs text-indigo-800 sm:grid-cols-3 [[data-theme=dark]_&]:text-indigo-200">
              <span className="flex items-center gap-2"><span className="rounded-full bg-indigo-600 px-2 py-0.5 font-bold text-white">۱</span> انتخاب محصول</span>
              <span className="flex items-center gap-2"><span className="rounded-full bg-indigo-600 px-2 py-0.5 font-bold text-white">۲</span> افزودن مواد و قطعات</span>
              <span className="flex items-center gap-2"><span className="rounded-full bg-indigo-600 px-2 py-0.5 font-bold text-white">۳</span> ذخیره پیش‌نویس</span>
            </div>
            <div className="rounded-xl bg-blue-500/5 p-4">
              <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-blue-600">
                <ClipboardList size={17} />
                اطلاعات اصلی ساختار
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <Field label="محصول نهایی *">
                  <div className="space-y-2">
                    <input
                      className={inputClass}
                      value={productSearch}
                      onChange={(e) => setProductSearch(e.target.value)}
                      disabled={Boolean(editingBom)}
                      placeholder="جست‌وجو در نام یا کد محصول..."
                      aria-label="جست‌وجوی محصول BOM"
                    />
                    <select
                      className={inputClass}
                      value={bomForm.productId}
                      disabled={Boolean(editingBom)}
                      onChange={(e) =>
                        setBomForm({
                          ...bomForm,
                          productId: e.target.value,
                          outputUnit: getItem(e.target.value)?.baseUnit || "PIECE",
                          outputQuantity: 1,
                        })
                      }
                    >
                      <option value="">انتخاب محصول</option>
                      {productOptions.map((product) => (
                        <option key={product.id} value={product.id}>
                          {product.sku} - {product.name}
                        </option>
                      ))}
                    </select>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] text-[var(--muted-foreground)]">{matchingProducts.length} محصول مطابق جست‌وجو {matchingProducts.length > 100 ? "(نمایش ۱۰۰ مورد اول)" : ""}</span>
                      {canCreateItem && !editingBom && (
                        <button type="button" disabled={busy} onClick={() => openCreateItem("bom-product")} className="inline-flex items-center gap-1 text-xs font-bold text-indigo-600 hover:underline"><Plus size={14}/> محصول جدید</button>
                      )}
                    </div>
                  </div>
                </Field>

                <Field label="نام ساختار *">
                  <input
                    className={inputClass}
                    value={bomForm.name}
                    onChange={(e) =>
                      setBomForm({ ...bomForm, name: e.target.value })
                    }
                    placeholder="مثلاً ساختار تولید کابل USB-C"
                  />
                </Field>

                <Field label="مقدار خروجی">
                  <input
                    type="number"
                    min="0.001"
                    step="0.001"
                    className={inputClass}
                    value={1}
                    disabled
                    title="مصرف BOM برای هر یک واحد پایه محصول ثبت می‌شود"
                  />
                </Field>

                <Field label="واحد خروجی">
                  <select
                    className={inputClass}
                    value={bomForm.outputUnit}
                    disabled
                    title="واحد خروجی، واحد پایه محصول ثبت‌شده در ERP است"
                  >
                    {Object.entries(unitLabels).map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label="توضیحات" full>
                  <textarea
                    rows={2}
                    className={inputClass}
                    value={bomForm.description}
                    onChange={(e) =>
                      setBomForm({
                        ...bomForm,
                        description: e.target.value,
                      })
                    }
                    placeholder="توضیحات ساختار..."
                  />
                </Field>
              </div>
            </div>

            <div>
              <div className="mb-3 flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-semibold">
                    مواد و قطعات موردنیاز
                  </h3>
                  <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                    اقلام مصرفی برای تولید یک واحد پایه محصول
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {canCreateItem && (
                    <button type="button" disabled={busy} onClick={() => openCreateItem("bom-component")} className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/30 bg-white px-3 py-2 text-xs font-semibold text-indigo-600 transition hover:bg-indigo-50 [[data-theme=dark]_&]:bg-slate-900"><Plus size={15}/> تعریف کالای جدید</button>
                  )}
                  <button type="button" onClick={() => setShowComponentForm(!showComponentForm)} className={buttonPrimary}>
                    <Plus size={16} /> افزودن قلم از فهرست
                  </button>
                </div>
              </div>

              {showComponentForm && (
                <div className="mb-4 rounded-xl border border-blue-500/30 bg-blue-500/5 p-4">
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <Field label="انتخاب ماده یا قطعه">
                      <div className="space-y-2">
                        <input
                          className={inputClass}
                          value={componentSearch}
                          onChange={(e) => setComponentSearch(e.target.value)}
                          placeholder="نام یا کد قطعه را جست‌وجو کنید..."
                          aria-label="جست‌وجوی مواد BOM"
                        />
                        <select
                          className={inputClass}
                          value={componentForm.itemId}
                          onChange={(e) => {
                            const selected = getItem(e.target.value);
                            setComponentForm({
                              ...componentForm,
                              itemId: e.target.value,
                              unit: selected?.baseUnit || "PIECE",
                            });
                          }}
                        >
                          <option value="">انتخاب کالا</option>
                          {componentOptions.map((item) => (
                            <option key={item.id} value={item.id}>{item.sku} - {item.name}</option>
                          ))}
                        </select>
                        <p className="text-[11px] text-[var(--muted-foreground)]">
                          {componentMatches.length} مورد قابل انتخاب {componentMatches.length > 100 ? "— ۱۰۰ مورد اول نمایش داده شده‌اند." : ""}
                          {componentMatches.length === 0 && " — اگر کالا وجود ندارد، از «تعریف کالای جدید» استفاده کنید."}
                        </p>
                      </div>
                    </Field>

                    <Field label="مقدار مصرف">
                      <input
                        type="number"
                        min="0.001"
                        step="0.001"
                        className={inputClass}
                        value={componentForm.quantity}
                        onChange={(e) =>
                          setComponentForm({
                            ...componentForm,
                            quantity: Number(e.target.value),
                          })
                        }
                      />
                    </Field>

                    <Field label="واحد مصرف">
                      <select
                        className={inputClass}
                        value={componentForm.unit}
                        disabled
                        title="واحد مصرف از واحد پایه ماده اولیه گرفته می‌شود"
                      >
                        {Object.entries(unitLabels).map(([key, label]) => (
                          <option key={key} value={key}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </Field>

                    <Field label="درصد ضایعات">
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.1"
                        className={inputClass}
                        value={componentForm.wastePercent}
                        onChange={(e) =>
                          setComponentForm({
                            ...componentForm,
                            wastePercent: Number(e.target.value),
                          })
                        }
                      />
                    </Field>

                    <Field label="شرح مصرف" full>
                      <input
                        className={inputClass}
                        value={componentForm.description}
                        onChange={(e) =>
                          setComponentForm({
                            ...componentForm,
                            description: e.target.value,
                          })
                        }
                        placeholder="مثلاً سیم داخلی کابل"
                      />
                    </Field>
                  </div>

                  <div className="mt-3 flex justify-end gap-2">
                    <button
                      onClick={() => setShowComponentForm(false)}
                      className="rounded-xl border border-[var(--border)] px-4 py-2 text-sm"
                    >
                      انصراف
                    </button>

                    <button
                      onClick={addComponent}
                      className={buttonPrimary}
                    >
                      <Plus size={15} />
                      اضافه کردن
                    </button>
                  </div>
                </div>
              )}

              <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
                <table className="w-full min-w-[600px] text-right text-sm">
                  <thead className="bg-indigo-50/80 text-xs text-slate-500 [[data-theme=dark]_&]:bg-slate-800/80 [[data-theme=dark]_&]:text-slate-300">
                    <tr>
                      <th className="px-3 py-3">کالا</th>
                      <th className="px-3 py-3">مقدار</th>
                      <th className="px-3 py-3">ضایعات</th>
                      <th className="px-3 py-3">مصرف کل</th>
                      <th className="px-3 py-3">حذف</th>
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-[var(--border)]">
                    {bomForm.components.map((component) => {
                      const item = getItem(component.itemId);

                      return (
                        <tr key={component.id}>
                          <td className="px-3 py-3">
                            <div className="font-medium">
                              {item?.name || "-"}
                            </div>
                            <div className="mt-1 text-xs text-[var(--muted-foreground)]">
                              {item?.sku}
                            </div>
                          </td>

                          <td className="px-3 py-3">
                            {formatNumber(component.quantity)}{" "}
                            {unitLabels[component.unit]}
                          </td>

                          <td className="px-3 py-3">
                            {formatNumber(component.wastePercent)}%
                          </td>

                          <td className="px-3 py-3 font-semibold text-blue-600">
                            {formatNumber(
                              component.quantity *
                                (1 + component.wastePercent / 100)
                            )}{" "}
                            {unitLabels[component.unit]}
                          </td>

                          <td className="px-3 py-3">
                            <button
                              onClick={() =>
                                removeComponent(component.id)
                              }
                              className="rounded-lg p-2 text-red-500 hover:bg-red-500/10"
                            >
                              <Trash2 size={16} />
                            </button>
                          </td>
                        </tr>
                      );
                    })}

                    {bomForm.components.length === 0 && (
                      <tr>
                        <td
                          colSpan={5}
                          className="py-10 text-center text-xs text-[var(--muted-foreground)]"
                        >
                          هنوز ماده یا قطعه‌ای اضافه نشده است
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-[var(--border)] pt-4">
              <button
                onClick={() => setBomModal(false)}
                disabled={busy}
                className="rounded-xl border border-[var(--border)] px-4 py-2.5 text-sm disabled:opacity-50"
              >
                انصراف
              </button>

              <button onClick={() => void saveBom()} disabled={busy} className={buttonPrimary}>
                <Save size={16} />
                ذخیره ساختار
              </button>
            </div>
          </div>
        </Modal>
      )}

      {/* DELETE CONFIRM */}
      {confirmDelete && (
        <Modal
          title="تأیید عملیات"
          onClose={() => setConfirmDelete(null)}
        >
          <div className="py-2">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-red-500/10 text-red-500">
              <Trash2 size={23} />
            </div>

            <p className="font-medium">
              آیا از انجام این عملیات اطمینان دارید؟
            </p>

            <p className="mt-2 text-sm text-[var(--muted-foreground)]">
              {items.some((item) => item.id === confirmDelete)
                ? "این کالا غیرفعال خواهد شد."
                : "این پیش‌نویس BOM بدون حذف تاریخچه بایگانی خواهد شد."}
            </p>

            <div className="mt-6 flex justify-end gap-2">
              <button
                onClick={() => setConfirmDelete(null)}
                className="rounded-xl border border-[var(--border)] px-4 py-2.5 text-sm"
              >
                انصراف
              </button>

              <button
                onClick={() => {
                  if (items.some((item) => item.id === confirmDelete)) {
                    void deactivateItem(confirmDelete);
                  } else {
                    void deleteBom(confirmDelete);
                  }
                }}
                className="rounded-xl bg-red-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-red-700"
              >
                تأیید
              </button>
            </div>
          </div>
        </Modal>
      )}
    </main>
  );
}

/* Reusable Components */

function StatCard({
  title,
  value,
  icon,
  color,
}: {
  title: string;
  value: number;
  icon: React.ReactNode;
  color: string;
}) {
  const colors: Record<string, string> = {
    blue: "bg-blue-500/10 text-blue-600",
    amber: "bg-amber-500/10 text-amber-600",
    emerald: "bg-emerald-500/10 text-emerald-600",
    violet: "bg-violet-500/10 text-violet-600",
  };

  return (
    <div className={`${cardClass} group relative overflow-hidden p-5 transition duration-300 hover:-translate-y-1 hover:shadow-xl`}>
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-xs text-[var(--muted-foreground)]">
            {title}
          </p>
          <p className="mt-3 text-3xl font-black tabular-nums tracking-tight">
            {value.toLocaleString("fa-IR")}
          </p>
        </div>

        <div className={`rounded-2xl p-3.5 transition group-hover:scale-110 ${colors[color]}`}>
          {icon}
        </div>
      </div>
    </div>
  );
}

function InfoBox({
  label,
  value,
  icon,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 [[data-theme=dark]_&]:border-slate-700 [[data-theme=dark]_&]:bg-slate-800/60">
      <div className="mb-2 flex items-center gap-2 text-[var(--muted-foreground)]">
        {icon}
        <span className="text-xs">{label}</span>
      </div>

      <p className="truncate text-sm font-semibold">{value}</p>
    </div>
  );
}

function Field({
  label,
  children,
  full = false,
}: {
  label: string;
  children: React.ReactNode;
  full?: boolean;
}) {
  return (
    <div className={full ? "sm:col-span-2" : ""}>
      <label className="mb-2 block text-xs font-medium text-[var(--muted-foreground)]">
        {label}
      </label>
      {children}
    </div>
  );
}

function Modal({
  title,
  children,
  onClose,
  wide = false,
}: {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  return (
    <div
      role="presentation"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3 backdrop-blur-md"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        dir="rtl"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`max-h-[92vh] w-full ${
          wide ? "max-w-5xl" : "max-w-xl"
        } overflow-y-auto rounded-[28px] border border-slate-200 bg-white p-5 text-slate-900 shadow-2xl sm:p-7 [[data-theme=dark]_&]:border-slate-700 [[data-theme=dark]_&]:bg-slate-900 [[data-theme=dark]_&]:text-white`}
      >
        <div className="mb-5 flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold">{title}</h2>

          <button
            type="button"
            onClick={onClose}
            aria-label="بستن پنجره"
            className="rounded-lg p-2 text-[var(--muted-foreground)] transition hover:bg-[var(--muted)]"
          >
            <X size={19} />
          </button>
        </div>

        {children}
      </div>
    </div>
  );
}
