import { ILLUSTRATIVE_PRODUCTS } from "./illustrative";
import { ACCOUNT_STATUSES, ROLES, normalizeRole, type AccountStatus, type ManagedUser, type Role } from "./types";

export const MANAGED_PRODUCTS = ILLUSTRATIVE_PRODUCTS.map((product) => ({
  id: product.productId,
  name: product.name,
}));

export const CANONICAL_PRODUCT_IDS = MANAGED_PRODUCTS.map((product) => product.id);

export const ALLOWED_EMAIL_DOMAIN = "targetbay.com";
export const UNREGISTERED_ACCESS_MESSAGE = "This email is not registered in BayIQ. Contact the Admin.";
export const INACTIVE_ACCESS_MESSAGE = "This account is inactive. Contact the Admin.";

export interface ManagedUserInput {
  displayName: string;
  email: string;
  role: Role;
  productIds: string[];
  status: AccountStatus;
}

export interface ProductChoice {
  id: string;
  name: string;
  archived?: boolean;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isAllowedTargetBayEmail(email: string): boolean {
  const normalized = normalizeEmail(email);
  return normalized.endsWith(`@${ALLOWED_EMAIL_DOMAIN}`) && normalized.length > ALLOWED_EMAIL_DOMAIN.length + 1;
}

export function managedUserDocId(email: string): string {
  return encodeURIComponent(normalizeEmail(email));
}

export function companyAccessForRole(role: Role): boolean {
  return role === "admin" || role === "hr_finance";
}

export function statusFromDisabled(disabled: boolean | undefined): AccountStatus {
  return disabled === true ? "inactive" : "active";
}

export function isAccountStatus(value: unknown): value is AccountStatus {
  return typeof value === "string" && (ACCOUNT_STATUSES as readonly string[]).includes(value);
}

export function productsRequired(role: Role): boolean {
  return role === "product_head" || role === "viewer";
}

export function resolveManagedProducts(live: ProductChoice[] = []): ProductChoice[] {
  const remaining = live.filter((product) => product.archived !== true);
  const resolved = MANAGED_PRODUCTS.map((canonical) => {
    const match = remaining.find((product) => product.id === canonical.id || product.name.trim().toLowerCase() === canonical.name.toLowerCase());
    return { id: match?.id ?? canonical.id, name: match?.name ?? canonical.name };
  });
  const extras = remaining.filter((product) => !resolved.some((item) => item.id === product.id || item.name.toLowerCase() === product.name.trim().toLowerCase()));
  return [...resolved, ...extras.map((product) => ({ id: product.id, name: product.name }))];
}

export function allowedProductIds(liveIds: string[]): Set<string> {
  return new Set([...CANONICAL_PRODUCT_IDS, ...liveIds.filter((id) => id.trim().length > 0)]);
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function parseManagedUserInput(raw: unknown, allowedIds: Set<string>): ManagedUserInput {
  const data = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const displayName = asString(data.displayName).trim();
  const email = normalizeEmail(asString(data.email));
  const role = normalizeRole(asString(data.role));
  const status = isAccountStatus(data.status) ? data.status : "active";
  const productIds = Array.isArray(data.productIds)
    ? [...new Set(data.productIds.filter((item): item is string => typeof item === "string").map((item) => item.trim()).filter(Boolean))]
    : [];

  if (displayName.length < 2 || displayName.length >= 80) {
    throw new Error("Enter a full name between 2 and 79 characters.");
  }
  if (!email.includes("@") || email.length > 160 || email !== normalizeEmail(email) || !isAllowedTargetBayEmail(email)) {
    throw new Error("Enter a TargetBay email address.");
  }
  if (!(ROLES as readonly string[]).includes(role)) {
    throw new Error("Choose a valid role.");
  }
  if (productIds.length > 50 || productIds.some((id) => id.length > 128 || !allowedIds.has(id))) {
    throw new Error("Assign products from the BayIQ product list.");
  }
  if (productsRequired(role) && productIds.length === 0) {
    throw new Error("Assign at least one product for Product Head and Viewer accounts.");
  }
  return { displayName, email, role, productIds, status };
}

export type LoginDecision =
  | { kind: "existing" }
  | { kind: "bind" }
  | { kind: "deny"; reason: "unregistered" | "inactive" | "conflict" };

export function decideLoginMapping(input: {
  uid: string;
  uidProfileExists: boolean;
  uidDisabled: boolean;
  managedExists: boolean;
  managedStatus: AccountStatus | null;
  managedUid: string | null;
}): LoginDecision {
  if (!input.managedExists) return { kind: "deny", reason: "unregistered" };
  if (input.managedUid && input.managedUid !== input.uid) return { kind: "deny", reason: "conflict" };
  if (input.managedStatus !== "active" || input.uidDisabled) return { kind: "deny", reason: "inactive" };
  if (input.uidProfileExists) return { kind: "existing" };
  return { kind: "bind" };
}

export function accessDeniedMessage(reason: "unregistered" | "inactive" | "conflict"): string {
  if (reason === "inactive") return INACTIVE_ACCESS_MESSAGE;
  return UNREGISTERED_ACCESS_MESSAGE;
}

export function managedUserFromProfile(input: {
  uid: string;
  email: string;
  displayName: string;
  role: string;
  productIds: string[];
  companyAccess: boolean;
  disabled?: boolean;
  lastLoginAt?: string;
  createdAt: string;
  updatedAt: string;
}): Omit<ManagedUser, "id"> {
  const role = normalizeRole(input.role);
  return {
    email: normalizeEmail(input.email),
    displayName: input.displayName.trim() || input.email,
    role,
    productIds: input.productIds,
    status: statusFromDisabled(input.disabled),
    uid: input.uid,
    lastLoginAt: input.lastLoginAt ?? null,
    companyAccess: companyAccessForRole(role),
    createdAt: input.createdAt,
    updatedAt: input.updatedAt,
    createdBy: "system",
  };
}

export function filterManagedUsers(
  users: ManagedUser[],
  filters: { search: string; role: string; productId: string; status: string },
): ManagedUser[] {
  const search = filters.search.trim().toLowerCase();
  return users.filter((user) => {
    if (search && !user.displayName.toLowerCase().includes(search) && !user.email.toLowerCase().includes(search)) return false;
    if (filters.role !== "all" && user.role !== filters.role) return false;
    if (filters.productId !== "all" && !user.productIds.includes(filters.productId) && user.role !== "admin" && user.role !== "hr_finance") return false;
    if (filters.status !== "all" && user.status !== filters.status) return false;
    return true;
  });
}
