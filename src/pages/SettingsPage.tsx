import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { CURRENCIES, ROLES, type Category, type Role } from "@shared/types";
import { Field } from "@/components/forms";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorNote, LoadingBlock } from "@/components/states";
import { useAuth } from "@/context/AuthContext";
import { ROLE_LABEL } from "@/lib/labels";
import { canManageAccess } from "@/lib/permissions";
import { controlClass, errorMessage } from "@/lib/utils";
import { deleteIllustrativeData, getSettings, listCategories, listProducts, listUsers, saveCategory, saveSettings, updateUserAccess } from "@/services/api";
import { listMarketingCategories, saveMarketingCategory } from "@/services/marketing";

export default function SettingsPage() {
  const { profile } = useAuth();
  const client = useQueryClient();
  const settings = useQuery({ queryKey: ["settings"], queryFn: getSettings });
  const expenseCategories = useQuery({ queryKey: ["categories", "expense"], queryFn: () => listCategories("expense_categories") });
  const revenueCategories = useQuery({ queryKey: ["categories", "revenue"], queryFn: () => listCategories("revenue_categories") });
  const marketingCategories = useQuery({ queryKey: ["categories", "marketing"], queryFn: listMarketingCategories });
  const users = useQuery({ queryKey: ["users"], queryFn: listUsers, enabled: profile?.role === "admin" });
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

  async function addCategory(kind: "expense_categories" | "revenue_categories", name: string) {
    if (!name.trim()) return;
    try {
      await saveCategory(kind, { name, sortOrder: 100, active: true });
      await client.invalidateQueries({ queryKey: ["categories"] });
      toast.success("Category added");
    } catch (error) {
      toast.error(errorMessage(error));
    }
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
        <CategoryCard title="Revenue categories" categories={revenueCategories.data ?? []} onAdd={(name) => void addCategory("revenue_categories", name)} onToggle={(category) => void saveCategory("revenue_categories", { ...category, active: !category.active }).then(() => client.invalidateQueries({ queryKey: ["categories"] }))} />
        <CategoryCard title="Expense categories" categories={expenseCategories.data ?? []} onAdd={(name) => void addCategory("expense_categories", name)} onToggle={(category) => void saveCategory("expense_categories", { ...category, active: !category.active }).then(() => client.invalidateQueries({ queryKey: ["categories"] }))} />
        <CategoryCard title="Marketing categories" categories={marketingCategories.data ?? []} onAdd={(name) => { if (!name.trim()) return; void saveMarketingCategory({ name, sortOrder: 100, active: true }).then(() => client.invalidateQueries({ queryKey: ["categories"] })).then(() => toast.success("Category added")).catch((error: unknown) => toast.error(errorMessage(error))); }} onToggle={(category) => void saveMarketingCategory({ ...category, active: !category.active }).then(() => client.invalidateQueries({ queryKey: ["categories"] }))} />
      </div>
      <section className="rounded-2xl border border-[#E6E8EF] bg-white p-5">
        <h2 className="font-semibold">Access</h2>
        <p className="mt-1 text-sm text-[#667085]">New TargetBay accounts start as viewers with no products. Grant a role here. Product Heads manage their assigned products. Company payroll stays with Admin and HR / Finance.</p>
        <div className="mt-4 space-y-4">
          {(users.data ?? []).map((user) => (
            <form key={user.id} className="grid gap-3 border-t border-[#F2F4F7] pt-4 md:grid-cols-[1fr_180px_auto]" onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              const productIds = (products.data ?? []).filter((product) => form.get(`product-${product.id}`) === "on").map((product) => product.id);
              void updateUserAccess({ ...user, role: String(form.get("role")) as Role, companyAccess: form.get("companyAccess") === "on", disabled: form.get("disabled") === "on", productIds, displayName: user.displayName }).then(() => {
                toast.success(`Updated ${user.displayName}`);
                return client.invalidateQueries({ queryKey: ["users"] });
              }).catch((error: unknown) => toast.error(errorMessage(error)));
            }}>
              <div>
                <p className="font-medium">{user.displayName}</p>
                <p className="text-xs text-[#667085]">{user.email}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {(products.data ?? []).filter((product) => !product.archived).map((product) => (
                    <label key={product.id} className="flex items-center gap-1 text-xs"><input type="checkbox" name={`product-${product.id}`} defaultChecked={user.productIds.includes(product.id)} />{product.name}</label>
                  ))}
                </div>
              </div>
              <div>
                <select name="role" className={controlClass} defaultValue={user.role}>{ROLES.map((role) => <option key={role} value={role}>{ROLE_LABEL[role]}</option>)}</select>
                <label className="mt-2 flex items-center gap-2 text-xs"><input type="checkbox" name="companyAccess" defaultChecked={user.companyAccess} /> Company-wide read</label>
                <label className="mt-2 flex items-center gap-2 text-xs"><input type="checkbox" name="disabled" defaultChecked={user.disabled === true} /> Disabled</label>
              </div>
              <Button type="submit" variant="secondary">Save access</Button>
            </form>
          ))}
        </div>
      </section>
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

function CategoryCard({ title, categories, onAdd, onToggle }: { title: string; categories: Category[]; onAdd: (name: string) => void; onToggle: (category: Category) => void }) {
  const [name, setName] = useState("");
  return (
    <section className="rounded-2xl border border-[#E6E8EF] bg-white p-5">
      <h2 className="font-semibold">{title}</h2>
      <ul className="mt-3 space-y-2 text-sm">
        {categories.map((category) => (
          <li key={category.id} className="flex items-center justify-between gap-3">
            <span>{category.name}</span>
            <button type="button" className="text-[#6D28D9]" onClick={() => onToggle(category)}>{category.active ? "Disable" : "Enable"}</button>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex gap-2">
        <input value={name} onChange={(event) => setName(event.target.value)} placeholder="New category" className={controlClass} />
        <Button type="button" variant="secondary" onClick={() => { onAdd(name); setName(""); }}>Add</Button>
      </div>
    </section>
  );
}
