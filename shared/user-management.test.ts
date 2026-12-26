import { describe, expect, it } from "vitest";
import {
  accessDeniedMessage,
  companyAccessForRole,
  decideLoginMapping,
  filterManagedUsers,
  managedUserDocId,
  managedUserFromProfile,
  normalizeEmail,
  parseManagedUserInput,
  resolveManagedProducts,
  UNREGISTERED_ACCESS_MESSAGE,
} from "./user-management";
import type { ManagedUser } from "./types";

const allowed = new Set(["bayengage", "bayreviews", "bayrewards", "cuezoe", "inboxeagle"]);

function user(partial: Partial<ManagedUser> & Pick<ManagedUser, "id" | "email" | "displayName" | "role">): ManagedUser {
  return {
    productIds: [],
    status: "active",
    uid: null,
    lastLoginAt: null,
    companyAccess: false,
    createdAt: "2026-12-23T00:00:00.000Z",
    updatedAt: "2026-12-23T00:00:00.000Z",
    createdBy: "admin",
    ...partial,
  };
}

describe("user management helpers", () => {
  it("normalizes email for the initial account mapping", () => {
    expect(normalizeEmail("  Person@TargetBay.com ")).toBe("person@targetbay.com");
    expect(managedUserDocId("Person@TargetBay.com")).toBe("person%40targetbay.com");
  });

  it("derives company-wide access from Admin and HR / Finance roles", () => {
    expect(companyAccessForRole("admin")).toBe(true);
    expect(companyAccessForRole("hr_finance")).toBe(true);
    expect(companyAccessForRole("product_head")).toBe(false);
    expect(companyAccessForRole("viewer")).toBe(false);
  });

  it("ignores a leftover companyAccess flag when mapping Product Head and Viewer profiles", () => {
    expect(managedUserFromProfile({
      uid: "head-1",
      email: "head@targetbay.com",
      displayName: "Pat Head",
      role: "product_head",
      productIds: ["bayengage"],
      companyAccess: true,
      createdAt: "2026-12-23T00:00:00.000Z",
      updatedAt: "2026-12-23T00:00:00.000Z",
    }).companyAccess).toBe(false);
    expect(managedUserFromProfile({
      uid: "viewer-1",
      email: "viewer@targetbay.com",
      displayName: "Vic Viewer",
      role: "viewer",
      productIds: ["inboxeagle"],
      companyAccess: true,
      createdAt: "2026-12-23T00:00:00.000Z",
      updatedAt: "2026-12-23T00:00:00.000Z",
    }).companyAccess).toBe(false);
  });

  it("accepts a Product Head with multiple assigned products", () => {
    expect(parseManagedUserInput({
      displayName: "Priya Shah",
      email: "Priya@TargetBay.com",
      role: "product_head",
      productIds: ["bayengage", "inboxeagle", "bayengage"],
      status: "active",
    }, allowed)).toEqual({
      displayName: "Priya Shah",
      email: "priya@targetbay.com",
      role: "product_head",
      productIds: ["bayengage", "inboxeagle"],
      status: "active",
    });
  });

  it("accepts only TargetBay emails for admin-created access", () => {
    expect(() => parseManagedUserInput({
      displayName: "Priya Shah",
      email: "priya@gmail.com",
      role: "viewer",
      productIds: ["bayengage"],
      status: "active",
    }, allowed)).toThrow(/TargetBay email/);
  });

  it("rejects unknown products and empty Product Head assignments", () => {
    expect(() => parseManagedUserInput({
      displayName: "Priya Shah",
      email: "priya@targetbay.com",
      role: "viewer",
      productIds: ["unknown"],
      status: "active",
    }, allowed)).toThrow(/product list/);
    expect(() => parseManagedUserInput({
      displayName: "Priya Shah",
      email: "priya@targetbay.com",
      role: "product_head",
      productIds: [],
      status: "active",
    }, allowed)).toThrow(/at least one product/);
  });

  it("maps a first login by email and keeps later logins on the Firebase UID", () => {
    expect(decideLoginMapping({
      uid: "uid-1",
      uidProfileExists: false,
      uidDisabled: false,
      managedExists: true,
      managedStatus: "active",
      managedUid: null,
    })).toEqual({ kind: "bind" });
    expect(decideLoginMapping({
      uid: "uid-1",
      uidProfileExists: true,
      uidDisabled: false,
      managedExists: true,
      managedStatus: "inactive",
      managedUid: "uid-1",
    })).toEqual({ kind: "deny", reason: "inactive" });
    expect(decideLoginMapping({
      uid: "uid-2",
      uidProfileExists: false,
      uidDisabled: false,
      managedExists: false,
      managedStatus: null,
      managedUid: null,
    })).toEqual({ kind: "deny", reason: "unregistered" });
    expect(decideLoginMapping({
      uid: "uid-3",
      uidProfileExists: true,
      uidDisabled: false,
      managedExists: false,
      managedStatus: null,
      managedUid: null,
    })).toEqual({ kind: "deny", reason: "unregistered" });
    expect(decideLoginMapping({
      uid: "uid-1",
      uidProfileExists: true,
      uidDisabled: true,
      managedExists: true,
      managedStatus: "active",
      managedUid: "uid-1",
    })).toEqual({ kind: "deny", reason: "inactive" });
    expect(decideLoginMapping({
      uid: "uid-2",
      uidProfileExists: false,
      uidDisabled: false,
      managedExists: true,
      managedStatus: "active",
      managedUid: "uid-1",
    })).toEqual({ kind: "deny", reason: "conflict" });
    expect(accessDeniedMessage("unregistered")).toBe(UNREGISTERED_ACCESS_MESSAGE);
  });

  it("resolves the five BayIQ products and filters the admin table", () => {
    expect(resolveManagedProducts([{ id: "custom-engage", name: "BayEngage" }]).map((product) => product.id)).toEqual([
      "custom-engage",
      "bayreviews",
      "bayrewards",
      "inboxeagle",
      "cuezoe",
    ]);
    const rows = [
      user({ id: "1", email: "ada@targetbay.com", displayName: "Ada Admin", role: "admin", companyAccess: true }),
      user({ id: "2", email: "pat@targetbay.com", displayName: "Pat Head", role: "product_head", productIds: ["bayengage"] }),
      user({ id: "3", email: "vic@targetbay.com", displayName: "Vic Viewer", role: "viewer", productIds: ["inboxeagle"], status: "inactive" }),
    ];
    expect(filterManagedUsers(rows, { search: "pat", role: "all", productId: "all", status: "all" }).map((item) => item.id)).toEqual(["2"]);
    expect(filterManagedUsers(rows, { search: "", role: "viewer", productId: "all", status: "all" }).map((item) => item.id)).toEqual(["3"]);
    expect(filterManagedUsers(rows, { search: "", role: "all", productId: "bayengage", status: "all" }).map((item) => item.id)).toEqual(["1", "2"]);
    expect(filterManagedUsers(rows, { search: "", role: "all", productId: "all", status: "inactive" }).map((item) => item.id)).toEqual(["3"]);
  });
});
