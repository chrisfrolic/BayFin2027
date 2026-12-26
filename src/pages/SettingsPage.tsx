import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { CURRENCIES, type Category } from "@shared/types";
import type { CategoryKind } from "@shared/categories";
import { Field } from "@/components/forms";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorNote, LoadingBlock } from "@/components/states";
import { UserManagement } from "@/components/user-management";
import { useAuth } from "@/context/AuthContext";
import { canManageAccess, canManageCategories } from "@/lib/permissions";
import { controlClass, errorMessage } from "@/lib/utils";
import { deleteCategory, deleteIllustrativeData, getSettings, isCategoryInUseError, listCategories, listInfrastructureCategories, listProducts, saveCategory, saveSettings } from "@/services/api";
import { listAiCategories, saveAiCategory } from "@/services/ai-costs";
import { listMarketingCategories, saveMarketingCategory } from "@/services/marketing";

export default function SettingsPage() {
  const { profile } = useAuth();
  const client = useQueryClient();
  const settings = useQuery({ queryKey: ["settings"], queryFn: getSettings });
  const expenseCategories = useQuery({ queryKey: ["categories", "expense"], queryFn: () => listCategories("expense_categories") });
  const revenueCategories = useQuery({ queryKey: ["categories", "revenue"], queryFn: () => listCategories("revenue_categories") });
  const marketingCategories = useQuery({ queryKey: ["categories", "marketing"], queryFn: listMarketingCategories });
  const aiCategories = useQuery({ queryKey: ["categories", "ai"], queryFn: listAiCategories });
  const infrastructureCategories = useQuery({ queryKey: ["categories", "infrastructure"], queryFn: listInfrastructureCategories });
  const products = useQuery({ queryKey: ["products"], queryFn: listProducts });
  const [pending, setPending] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  if (!profile) return null;
  if (!canManageAccess(profile.role)) return <EmptyState title="Settings are limited to admins" body="Category lists are available while you enter revenue and expenses. Access changes are made by an administrator." />;
  if (settings.isLoading) return <LoadingBlock />;
  if (settings.error || !settings.data) return <ErrorNote message={errorMessage(settings.error ?? new Error("Settings are unavailable."))} />;

  async function saveCompany(form: FormData) {
    setPending(true);
    try {
      await saveSettings({
        companyName: String(form.get("companyName") || "TargetBay"),
        defaultCurrency: String(form.get("defaultCurrency") || "USD"),
        financialYearStartMonth: Number(form.get("financialYearStartMonth") || 1),
        sampleData: settings.data?.sampleData ?? false,
        closedThroughPeriod: String(form.get("closedThroughPeriod") || ""),
      });
      await client.invalidateQueries({ queryKey: ["settings"] });
      toast.success("Settings saved");
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  async function addCategory(kind: "expense_categories" | "revenue_categories" | "infrastructure_categories", name: string) {
    if (!name.trim()) return;
    try {
      await saveCategory(kind, { name, sortOrder: 100, active: true });
      await client.invalidateQueries({ queryKey: ["categories"] });
      toast.success("Category added");
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }

  async function refreshCategories() {
    await client.invalidateQueries({ queryKey: ["categories"] });
  }

  return (
    <div className="space-y-5">
      <form className="grid gap-4 rounded-2xl border border-[#E6E8EF] bg-white p-5 md:grid-cols-3" onSubmit={(event) => { event.preventDefault(); void saveCompany(new FormData(event.currentTarget)); }}>
        <Field label="Company name"><input name="companyName" className={controlClass} defaultValue={settings.data.companyName} /></Field>
        <Field label="Default currency">
          <select name="defaultCurrency" className={controlClass} defaultValue={settings.data.defaultCurrency}>{CURRENCIES.map((item) => <option key={item}>{item}</option>)}</select>
        </Field>
        <Field label="Financial year starts">
          <select name="financialYearStartMonth" className={controlClass} defaultValue={String(settings.data.financialYearStartMonth)}>
            {Array.from({ length: 12 }, (_, index) => <option key={index + 1} value={index + 1}>{new Date(Date.UTC(2026, index, 1)).toLocaleString("en-US", { month: "long", timeZone: "UTC" })}</option>)}
          </select>
        </Field>
        <Field label="Close books through">
          <input name="closedThroughPeriod" className={controlClass} type="month" defaultValue={settings.data.closedThroughPeriod ?? ""} />
        </Field>
        <div className="md:col-span-3"><Button disabled={pending} type="submit">{pending ? "Saving…" : "Save settings"}</Button></div>
      </form>
      <div className="grid gap-4 lg:grid-cols-2">
        <CategoryCard
          title="Revenue categories"
          kind="revenue_categories"
          categories={revenueCategories.data ?? []}
          canManage={canManageCategories(profile.role)}
          onAdd={(name) => void addCategory("revenue_categories", name)}
          onToggle={(category) => void saveCategory("revenue_categories", { ...category, active: !category.active }).then(() => refreshCategories()).catch((error: unknown) => toast.error(errorMessage(error)))}
          onChanged={() => refreshCategories()}
        />
        <CategoryCard
          title="Expense categories"
          kind="expense_categories"
          categories={expenseCategories.data ?? []}
          canManage={canManageCategories(profile.role)}
          onAdd={(name) => void addCategory("expense_categories", name)}
          onToggle={(category) => void saveCategory("expense_categories", { ...category, active: !category.active }).then(() => refreshCategories()).catch((error: unknown) => toast.error(errorMessage(error)))}
          onChanged={() => refreshCategories()}
        />
        <CategoryCard
          title="AI categories"
          kind="ai_categories"
          categories={aiCategories.data ?? []}
          canManage={canManageCategories(profile.role)}
          onAdd={(name) => { if (!name.trim()) return; void saveAiCategory({ name, sortOrder: 100, active: true }).then(() => refreshCategories()).then(() => toast.success("Category added")).catch((error: unknown) => toast.error(errorMessage(error))); }}
          onToggle={(category) => void saveAiCategory({ ...category, active: !category.active }).then(() => refreshCategories()).catch((error: unknown) => toast.error(errorMessage(error)))}
          onChanged={() => refreshCategories()}
        />
        <CategoryCard
          title="Marketing categories"
          kind="marketing_categories"
          categories={marketingCategories.data ?? []}
          canManage={canManageCategories(profile.role)}
          onAdd={(name) => { if (!name.trim()) return; void saveMarketingCategory({ name, sortOrder: 100, active: true }).then(() => refreshCategories()).then(() => toast.success("Category added")).catch((error: unknown) => toast.error(errorMessage(error))); }}
          onToggle={(category) => void saveMarketingCategory({ ...category, active: !category.active }).then(() => refreshCategories()).catch((error: unknown) => toast.error(errorMessage(error)))}
          onChanged={() => refreshCategories()}
        />
        <CategoryCard
          title="Infrastructure categories"
          kind="infrastructure_categories"
          categories={infrastructureCategories.data ?? []}
          canManage={canManageCategories(profile.role)}
          onAdd={(name) => void addCategory("infrastructure_categories", name)}
          onToggle={(category) => void saveCategory("infrastructure_categories", { ...category, active: !category.active }).then(() => refreshCategories()).catch((error: unknown) => toast.error(errorMessage(error)))}
          onChanged={() => refreshCategories()}
        />
      </div>
      <UserManagement products={products.data ?? []} />
      <section className="rounded-2xl border border-rose-200 bg-white p-5">
        <h2 className="font-semibold">Illustrative sample data</h2>
        <p className="mt-1 text-sm text-[#667085]">Removes products, records, employees, and summaries marked as illustrative. Records you added are kept.</p>
        <Button className="mt-3" variant="danger" onClick={() => setConfirmDelete(true)}>Delete sample data</Button>
      </section>
      <ConfirmDialog open={confirmDelete} onOpenChange={setConfirmDelete} title="Delete illustrative sample data?" description="This cannot be undone. Live records without the illustrative flag are kept." confirmLabel="Delete sample data" destructive pending={pending} onConfirm={() => {
        setPending(true);
        void deleteIllustrativeData().then((count) => {
          toast.success(`Removed ${count} sample records`);
          setConfirmDelete(false);
          return client.invalidateQueries();
        }).catch((error: unknown) => toast.error(errorMessage(error))).finally(() => setPending(false));
      }} />
    </div>
  );
}

function CategoryCard({ title, kind, categories, canManage, onAdd, onToggle, onChanged }: { title: string; kind: CategoryKind; categories: Category[]; canManage: boolean; onAdd: (name: string) => void; onToggle: (category: Category) => void; onChanged: () => Promise<void> }) {
  const [name, setName] = useState("");
  const [pendingDelete, setPendingDelete] = useState<Category | null>(null);
  const [inUse, setInUse] = useState<Category | null>(null);
  const [busy, setBusy] = useState(false);

  async function confirmDelete() {
    if (!pendingDelete) return;
    setBusy(true);
    try {
      await deleteCategory(kind, pendingDelete.id);
      toast.success("Category deleted");
      setPendingDelete(null);
      await onChanged();
    } catch (error) {
      if (isCategoryInUseError(error)) {
        setInUse(pendingDelete);
        setPendingDelete(null);
      } else {
        toast.error(errorMessage(error));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-2xl border border-[#E6E8EF] bg-white p-5">
      <h2 className="font-semibold">{title}</h2>
      <ul className="mt-3 space-y-2 text-sm">
        {categories.map((category) => (
          <li key={category.id} className="flex items-center justify-between gap-3">
            <span>{category.name}</span>
            {canManage ? (
              <span className="flex items-center gap-3">
                <button type="button" className="text-[#6D28D9]" onClick={() => onToggle(category)}>{category.active ? "Disable" : "Enable"}</button>
                <button type="button" className="text-rose-700" onClick={() => setPendingDelete(category)}>Delete</button>
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      {canManage ? (
        <div className="mt-3 flex gap-2">
          <input value={name} onChange={(event) => setName(event.target.value)} placeholder="New category" className={controlClass} />
          <Button type="button" variant="secondary" onClick={() => { onAdd(name); setName(""); }}>Add</Button>
        </div>
      ) : null}
      <ConfirmDialog
        open={pendingDelete != null}
        onOpenChange={(open) => { if (!open && !busy) setPendingDelete(null); }}
        title="Delete Category?"
        description={`Are you sure you want to delete "${pendingDelete?.name ?? ""}"? This action cannot be undone.`}
        confirmLabel="Delete Category"
        destructive
        pending={busy}
        onConfirm={() => void confirmDelete()}
      />
      <ConfirmDialog
        open={inUse != null}
        onOpenChange={(open) => { if (!open) setInUse(null); }}
        title="Category in use"
        description="This category is already used in existing transactions and cannot be deleted. You can disable it to prevent future use."
        confirmLabel={inUse?.active ? "Disable" : "Close"}
        pending={busy}
        onConfirm={() => {
          if (inUse?.active) onToggle(inUse);
          setInUse(null);
        }}
      />
    </section>
  );
}
