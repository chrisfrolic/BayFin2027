import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ACCOUNT_STATUSES, ROLES, type AccountStatus, type ManagedUser, type Product, type Role } from "@shared/types";
import { filterManagedUsers, resolveManagedProducts } from "@shared/user-management";
import { Field } from "@/components/forms";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/ui/alert-dialog";
import { EmptyState, ErrorNote, LoadingBlock } from "@/components/states";
import { ROLE_LABEL } from "@/lib/labels";
import { controlClass, errorMessage } from "@/lib/utils";
import { createManagedUser, deleteManagedUser, listManagedUsers, setManagedUserStatus, updateManagedUser } from "@/services/api";

const STATUS_LABEL: Record<AccountStatus, string> = {
  active: "Active",
  inactive: "Inactive",
};

interface UserFormState {
  displayName: string;
  email: string;
  role: Role;
  productIds: string[];
  status: AccountStatus;
}

const blankForm: UserFormState = {
  displayName: "",
  email: "",
  role: "viewer",
  productIds: [],
  status: "active",
};

function formatLastLogin(value: string | null): string {
  if (!value) return "Never";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

export function UserManagement({ products }: { products: Product[] }) {
  const client = useQueryClient();
  const users = useQuery({ queryKey: ["managed-users"], queryFn: listManagedUsers });
  const productChoices = useMemo(() => resolveManagedProducts(products), [products]);
  const productName = useMemo(() => new Map(productChoices.map((product) => [product.id, product.name])), [productChoices]);
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("all");
  const [productId, setProductId] = useState("all");
  const [status, setStatus] = useState("all");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<ManagedUser | null>(null);
  const [form, setForm] = useState<UserFormState>(blankForm);
  const [pending, setPending] = useState(false);
  const [removing, setRemoving] = useState<ManagedUser | null>(null);

  const filtered = useMemo(
    () => filterManagedUsers(users.data ?? [], { search, role, productId, status }),
    [users.data, search, role, productId, status],
  );

  function startCreate() {
    setEditing(null);
    setForm(blankForm);
    setOpen(true);
  }

  function startEdit(user: ManagedUser) {
    setEditing(user);
    setForm({
      displayName: user.displayName,
      email: user.email,
      role: user.role,
      productIds: user.productIds,
      status: user.status,
    });
    setOpen(true);
  }

  function toggleProduct(id: string) {
    setForm((current) => ({
      ...current,
      productIds: current.productIds.includes(id) ? current.productIds.filter((item) => item !== id) : [...current.productIds, id],
    }));
  }

  async function save() {
    setPending(true);
    try {
      if (editing) {
        await updateManagedUser({
          id: editing.id,
          displayName: form.displayName,
          role: form.role,
          productIds: form.productIds,
          status: form.status,
        });
        toast.success(`Updated ${form.displayName}`);
      } else {
        await createManagedUser(form);
        toast.success(`Created ${form.displayName}`);
      }
      setOpen(false);
      await client.invalidateQueries({ queryKey: ["managed-users"] });
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  async function changeStatus(user: ManagedUser, next: AccountStatus) {
    try {
      await setManagedUserStatus(user.id, next);
      toast.success(`${user.displayName} is now ${STATUS_LABEL[next].toLowerCase()}`);
      await client.invalidateQueries({ queryKey: ["managed-users"] });
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }

  async function confirmDelete() {
    if (!removing) return;
    setPending(true);
    try {
      await deleteManagedUser(removing.id);
      toast.success(`Deleted ${removing.displayName}`);
      setRemoving(null);
      await client.invalidateQueries({ queryKey: ["managed-users"] });
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="rounded-2xl border border-[#E6E8EF] bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">User Management</h2>
          <p className="mt-1 text-sm text-[#667085]">Create BayIQ access by email, role, and products. Users sign in with their existing account. No invitation email is sent.</p>
        </div>
        <Button type="button" onClick={startCreate}>Create User</Button>
      </div>
      <div className="mt-4 grid gap-3 md:grid-cols-4">
        <input className={controlClass} value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name or email" aria-label="Search users" />
        <select className={controlClass} value={role} onChange={(event) => setRole(event.target.value)} aria-label="Filter by role">
          <option value="all">All roles</option>
          {ROLES.map((item) => <option key={item} value={item}>{ROLE_LABEL[item]}</option>)}
        </select>
        <select className={controlClass} value={productId} onChange={(event) => setProductId(event.target.value)} aria-label="Filter by product">
          <option value="all">All products</option>
          {productChoices.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}
        </select>
        <select className={controlClass} value={status} onChange={(event) => setStatus(event.target.value)} aria-label="Filter by status">
          <option value="all">All statuses</option>
          {ACCOUNT_STATUSES.map((item) => <option key={item} value={item}>{STATUS_LABEL[item]}</option>)}
        </select>
      </div>
      {users.isLoading ? <div className="mt-4"><LoadingBlock label="Loading users…" /></div> : null}
      {users.error ? <div className="mt-4"><ErrorNote message={errorMessage(users.error)} /></div> : null}
      {!users.isLoading && !users.error && filtered.length === 0 ? (
        <div className="mt-4">
          <EmptyState title="No users match these filters" body="Create a user with an email, role, and product allocation. They can sign in after that configuration is saved." action={<Button type="button" onClick={startCreate}>Create User</Button>} />
        </div>
      ) : null}
      {filtered.length > 0 ? (
        <div className="mt-4 overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-[#E6E8EF] text-xs tracking-wide text-[#667085] uppercase">
              <tr>
                <th className="px-3 py-2 font-medium">Name</th>
                <th className="px-3 py-2 font-medium">Email</th>
                <th className="px-3 py-2 font-medium">Role</th>
                <th className="px-3 py-2 font-medium">Assigned Products</th>
                <th className="px-3 py-2 font-medium">Account Status</th>
                <th className="px-3 py-2 font-medium">Last Login</th>
                <th className="px-3 py-2 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((user) => (
                <tr key={user.id} className="border-b border-[#F2F4F7] align-top">
                  <td className="px-3 py-3 font-medium">{user.displayName}</td>
                  <td className="px-3 py-3 text-[#667085]">{user.email}</td>
                  <td className="px-3 py-3">{ROLE_LABEL[user.role]}</td>
                  <td className="px-3 py-3">{user.role === "admin" || user.role === "hr_finance" ? "All products" : user.productIds.map((id) => productName.get(id) ?? id).join(", ") || "None"}</td>
                  <td className="px-3 py-3">{STATUS_LABEL[user.status]}</td>
                  <td className="px-3 py-3 text-[#667085]">{formatLastLogin(user.lastLoginAt)}</td>
                  <td className="px-3 py-3">
                    <div className="flex flex-wrap gap-2">
                      <Button type="button" size="sm" variant="secondary" onClick={() => startEdit(user)}>Edit</Button>
                      {user.status === "active" ? (
                        <Button type="button" size="sm" variant="secondary" onClick={() => void changeStatus(user, "inactive")}>Deactivate</Button>
                      ) : (
                        <Button type="button" size="sm" variant="secondary" onClick={() => void changeStatus(user, "active")}>Activate</Button>
                      )}
                      <Button type="button" size="sm" variant="secondary" onClick={() => setRemoving(user)}>Delete</Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader
            title={editing ? "Edit user" : "Create User"}
            description="Save the role and product access now. BayIQ maps this configuration when the person signs in with the same email."
          />
          <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); void save(); }}>
            <Field label="Full Name">
              <input className={controlClass} value={form.displayName} onChange={(event) => setForm((current) => ({ ...current, displayName: event.target.value }))} required minLength={2} maxLength={80} />
            </Field>
            <Field label="Email Address">
              <input className={controlClass} type="email" value={form.email} onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))} required disabled={!!editing} />
            </Field>
            <Field label="Role">
              <select className={controlClass} value={form.role} onChange={(event) => setForm((current) => ({ ...current, role: event.target.value as Role }))}>
                {ROLES.map((item) => <option key={item} value={item}>{ROLE_LABEL[item]}</option>)}
              </select>
            </Field>
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium text-[#344054]">Assigned Products</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {productChoices.map((product) => (
                  <label key={product.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={form.productIds.includes(product.id)} onChange={() => toggleProduct(product.id)} />
                    {product.name}
                  </label>
                ))}
              </div>
            </fieldset>
            <Field label="Status">
              <select className={controlClass} value={form.status} onChange={(event) => setForm((current) => ({ ...current, status: event.target.value as AccountStatus }))}>
                {ACCOUNT_STATUSES.map((item) => <option key={item} value={item}>{STATUS_LABEL[item]}</option>)}
              </select>
            </Field>
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={pending}>{pending ? "Saving…" : editing ? "Save changes" : "Create User"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={removing != null}
        onOpenChange={(open) => { if (!open) setRemoving(null); }}
        title="Delete this user?"
        description="This removes BayIQ access immediately. The person can sign in with Google again only after Admin recreates the account. No email is sent."
        confirmLabel="Delete user"
        destructive
        pending={pending}
        onConfirm={() => void confirmDelete()}
      />
    </section>
  );
}
