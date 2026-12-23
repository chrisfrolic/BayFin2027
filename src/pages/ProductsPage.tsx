import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { useNavigate } from "react-router-dom";
import { z } from "zod";
import { PRODUCT_STATUSES, type Product } from "@shared/types";
import { Field } from "@/components/forms";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import { EmptyState, ErrorNote, LoadingBlock } from "@/components/states";
import { useAuth } from "@/context/AuthContext";
import { useFilters } from "@/context/FilterContext";
import { PRODUCT_STATUS_LABEL } from "@/lib/labels";
import { canManageProducts } from "@/lib/permissions";
import { sortProductsByCode } from "@/lib/product-sort";
import { controlClass, errorMessage } from "@/lib/utils";
import { listProducts, newId, recomputePeriod, saveProduct, setProductArchived } from "@/services/api";
import { toast } from "sonner";

const schema = z.object({
  name: z.string().trim().min(2, "Enter a product name.").max(80),
  code: z.string().trim().min(2, "Enter a product code.").max(16).regex(/^[A-Za-z0-9-]+$/, "Use letters, numbers, or hyphens."),
  status: z.enum(PRODUCT_STATUSES),
  description: z.string().max(400),
  logoUrl: z.string().max(300).refine((value) => value === "" || /^https?:\/\/.+/.test(value), "Enter a valid logo URL."),
  manager: z.string().max(80),
  launchDate: z.string().refine((value) => value === "" || /^\d{4}-\d{2}-\d{2}$/.test(value), "Enter a valid launch date."),
  website: z.string().max(200).refine((value) => value === "" || /^https?:\/\/.+/.test(value), "Enter a valid website."),
});

type FormValues = z.infer<typeof schema>;

const blank: FormValues = { name: "", code: "", status: "active", description: "", logoUrl: "", manager: "", launchDate: "", website: "" };

export default function ProductsPage() {
  const { profile } = useAuth();
  const { setProductId, currency, period } = useFilters();
  const navigate = useNavigate();
  const client = useQueryClient();
  const products = useQuery({ queryKey: ["products"], queryFn: listProducts });
  const [editing, setEditing] = useState<Product | null>(null);
  const [open, setOpen] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [confirm, setConfirm] = useState<Product | null>(null);
  const [pending, setPending] = useState(false);
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: blank });
  const canEdit = profile ? canManageProducts(profile.role) : false;

  function start(product?: Product) {
    setEditing(product ?? null);
    form.reset(product ? {
      name: product.name,
      code: product.code,
      status: product.status,
      description: product.description,
      logoUrl: product.logoUrl,
      manager: product.manager,
      launchDate: product.launchDate,
      website: product.website,
    } : blank);
    setOpen(true);
  }

  async function submit(values: FormValues) {
    if (!profile) return;
    setPending(true);
    try {
      await saveProduct({
        id: editing?.id ?? newId("products"),
        ...values,
        code: values.code.toUpperCase(),
        archived: editing?.archived ?? false,
        illustrative: editing?.illustrative ?? false,
        createdAt: editing?.createdAt,
        createdBy: editing?.createdBy ?? profile.id,
      }, profile.id);
      await recomputePeriod(currency, period);
      await client.invalidateQueries({ queryKey: ["products"] });
      await client.invalidateQueries({ queryKey: ["summary"] });
      await client.invalidateQueries({ queryKey: ["summaries"] });
      toast.success(editing ? "Product updated" : "Product added");
      setOpen(false);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  async function archive() {
    if (!confirm) return;
    setPending(true);
    try {
      await setProductArchived(confirm, !confirm.archived);
      await recomputePeriod(currency, period);
      await client.invalidateQueries({ queryKey: ["products"] });
      await client.invalidateQueries({ queryKey: ["summary"] });
      await client.invalidateQueries({ queryKey: ["summaries"] });
      toast.success(confirm.archived ? "Product restored" : "Product archived");
      setConfirm(null);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  if (!profile) return null;
  if (products.isLoading) return <LoadingBlock />;
  if (products.error) return <ErrorNote message={errorMessage(products.error)} />;
  const rows = sortProductsByCode((products.data ?? []).filter((product) => showArchived || !product.archived));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex items-center gap-2 text-sm text-[#344054]">
          <input type="checkbox" checked={showArchived} onChange={(event) => setShowArchived(event.target.checked)} />
          Show archived
        </label>
        {canEdit ? <Button onClick={() => start()}>Add product</Button> : null}
      </div>
      {rows.length === 0 ? <EmptyState title="No products" body="Add a product to include it in workspaces, revenue, and allocations." /> : (
        <div className="overflow-x-auto rounded-2xl border border-[#E6E8EF] bg-white">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="border-b border-[#E6E8EF] text-left text-xs tracking-wide text-[#667085] uppercase">
              <tr>{["Product", "Code", "Description", "Status", "Created", ""].map((label) => <th key={label} className="px-4 py-3 font-medium">{label}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((product) => (
                <tr key={product.id} className="border-b border-[#F2F4F7]">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <span className="grid size-9 place-items-center rounded-lg bg-[#F5F3FF] text-xs font-semibold text-[#6D28D9]">{product.name.slice(0, 2).toUpperCase()}</span>
                      <span className="font-medium">{product.name}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3">{product.code}</td>
                  <td className="px-4 py-3 text-[#667085]">{product.description || "—"}</td>
                  <td className="px-4 py-3">{PRODUCT_STATUS_LABEL[product.status]}{product.archived ? " · Archived" : ""}</td>
                  <td className="px-4 py-3">{product.createdAt.slice(0, 10)}</td>
                  <td className="px-4 py-3 text-right">
                    <button type="button" className="mr-3 text-[#6D28D9]" onClick={() => { setProductId(product.id); navigate("/workspace"); }}>View</button>
                    {canEdit ? <button type="button" className="mr-3 text-[#344054]" onClick={() => start(product)}>Edit</button> : null}
                    {canEdit ? <button type="button" className="text-[#344054]" onClick={() => setConfirm(product)}>{product.archived ? "Restore" : "Archive"}</button> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader title={editing ? "Edit product" : "Add product"} description="New products are available in workspaces, revenue, and allocations immediately." />
          <form className="grid gap-4 md:grid-cols-2" onSubmit={form.handleSubmit((values) => void submit(values))}>
            <Field label="Product name" error={form.formState.errors.name?.message}><input className={controlClass} {...form.register("name")} /></Field>
            <Field label="Product code" error={form.formState.errors.code?.message}><input className={controlClass} {...form.register("code")} /></Field>
            <Field label="Status" error={form.formState.errors.status?.message}>
              <select className={controlClass} {...form.register("status")}>{PRODUCT_STATUSES.map((status) => <option key={status} value={status}>{PRODUCT_STATUS_LABEL[status]}</option>)}</select>
            </Field>
            <Field label="Product manager" error={form.formState.errors.manager?.message}><input className={controlClass} {...form.register("manager")} /></Field>
            <Field label="Description" error={form.formState.errors.description?.message}><input className={controlClass} {...form.register("description")} /></Field>
            <Field label="Launch date" error={form.formState.errors.launchDate?.message}><input type="date" className={controlClass} {...form.register("launchDate")} /></Field>
            <Field label="Logo URL" error={form.formState.errors.logoUrl?.message}><input className={controlClass} {...form.register("logoUrl")} /></Field>
            <Field label="Website" error={form.formState.errors.website?.message}><input className={controlClass} {...form.register("website")} /></Field>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save product"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(next) => { if (!next) setConfirm(null); }}
        title={confirm?.archived ? "Restore product?" : "Archive product?"}
        description={confirm?.archived ? "The product will return to selectors and future reporting." : "Archived products stay in historical reports and disappear from new entries."}
        confirmLabel={confirm?.archived ? "Restore" : "Archive"}
        pending={pending}
        onConfirm={() => void archive()}
      />
    </div>
  );
}
