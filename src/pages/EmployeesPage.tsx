import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { formatBps, formatMoney, minorToInput, parseMoneyToMinor } from "@shared/money";
import { currentPeriod } from "@shared/periods";
import { allocationSliceForProduct, commonEmployeeGroupName, compareEmployeeCostNames, employeeAllocatedToProduct, visibleEmployeeCostDesignation } from "@shared/employee-costs";
import { findExistingImportMatch, parseEmployeeImportRows } from "@shared/employee-import";
import { CURRENCIES, EMPLOYMENT_STATUSES, type CommonEmployeeCost, type Employee, type EmployeeAllocation, type UserProfile } from "@shared/types";
import { AllocationEditor, emptyRow, Field, rowsToAllocation, type AllocationRow } from "@/components/forms";
import { EmptyState, ErrorNote, LoadingBlock, Pagination } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import { useAuth } from "@/context/AuthContext";
import { useFilters } from "@/context/FilterContext";
import { exportCsv, majorUnits } from "@/lib/export";
import { EMPLOYMENT_LABEL } from "@/lib/labels";
import { canManageAssignedEmployees, canViewAllocationPercent, canViewCommonHeadcount, canViewSalaries, employeeShareProductIds, isProductHead, salaryRegisterVisible } from "@/lib/permissions";
import { readImportRows } from "@/lib/import-file";
import { controlClass, errorMessage } from "@/lib/utils";
import { carryForwardAllocations, getSummary, listAllocations, listCommonEmployeeCosts, listEmployeeCostLines, listEmployees, listProducts, newId, saveAllocation, saveCommonEmployeeCost, saveEmployee } from "@/services/api";

const schema = z.object({
  employeeCode: z.string().trim().max(20),
  name: z.string().trim().min(2, "Enter a name.").max(80),
  designation: z.string().trim().max(80),
  team: z.string().trim().min(2, "Select a product.").max(80),
  employmentStatus: z.enum(EMPLOYMENT_STATUSES),
  joiningDate: z.string().trim().refine((value) => value === "" || /^\d{4}-\d{2}-\d{2}$/.test(value), "Choose a joining date."),
  monthlyCost: z.string().min(1, "Enter the monthly cost."),
  currency: z.string().length(3),
});

export default function EmployeesPage() {
  const { profile } = useAuth();
  const { currency, period, productId } = useFilters();
  const client = useQueryClient();
  const allowed = profile ? canManageAssignedEmployees(profile) : false;
  const writable = profile ? canViewSalaries(profile.role) : false;
  const companyRegister = profile ? canViewSalaries(profile.role) : false;
  const showSharePercent = profile ? canViewAllocationPercent(profile.role) : false;
  const productHead = profile ? isProductHead(profile.role) : false;
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [allocating, setAllocating] = useState<Employee | null>(null);
  const [editingCommon, setEditingCommon] = useState(false);
  const [editingCommonRecord, setEditingCommonRecord] = useState<CommonEmployeeCost | null>(null);
  const [headcount, setHeadcount] = useState("1");
  const [rows, setRows] = useState<AllocationRow[]>([emptyRow()]);
  const [importRows, setImportRows] = useState<Record<string, string>[]>([]);
  const [pending, setPending] = useState(false);
  const employees = useQuery({ queryKey: ["employees"], queryFn: listEmployees, enabled: allowed });
  const allocations = useQuery({ queryKey: ["allocations", currency, period], queryFn: () => listAllocations(currency, period), enabled: allowed });
  const products = useQuery({ queryKey: ["products"], queryFn: listProducts, enabled: allowed });
  const common = useQuery({ queryKey: ["common-employees", currency, period], queryFn: () => listCommonEmployeeCosts(currency, period), enabled: allowed });
  const register = profile ? salaryRegisterVisible(profile, productId) : false;
  const summary = useQuery({ queryKey: ["summary", currency, period, register ? "company" : productId], queryFn: () => getSummary(currency, period, register ? null : productId), enabled: companyRegister });
  const form = useForm({ resolver: zodResolver(schema) });
  const watchedTeam = form.watch("team");
  const commonMode = editingCommon || (!editing && watchedTeam === "Common");
  const allocationFor = (employeeId: string) => allocations.data?.find((item) => item.employeeId === employeeId);
  const filtered = (employees.data ?? []).filter((employee) => {
    const matchesSearch = `${employee.name} ${employee.employeeCode} ${employee.team} ${employee.designation}`.toLowerCase().includes(search.toLowerCase());
    if (!matchesSearch) return false;
    if (register) return true;
    return employeeAllocatedToProduct(allocationFor(employee.id), productId);
  }).sort((a, b) => compareEmployeeCostNames(a.name, b.name) || a.id.localeCompare(b.id));
  const weights = (summary.data?.products ?? []).map((product) => ({ productId: product.productId, weight: Math.max(0, product.revenueMinor) }));
  const productChoices = (products.data ?? []).filter((product) => !product.archived && (!productHead || profile?.productIds.includes(product.id))).sort((a, b) => a.name.localeCompare(b.name));
  const selectedProductName = products.data?.find((product) => product.id === productId)?.name ?? "this product";
  const productAllocated = (employees.data ?? []).filter((employee) => employeeAllocatedToProduct(allocationFor(employee.id), productId));
  const allocatedCostMinor = productAllocated.reduce((sum, employee) => sum + (allocationSliceForProduct(allocationFor(employee.id), productId)?.amountMinor ?? 0), 0);
  useEffect(() => { setPage(0); }, [productId, period, currency, search]);

  function start(employee?: Employee) {
    setEditing(employee ?? null);
    setEditingCommon(false);
    setEditingCommonRecord(null);
    setHeadcount("1");
    setRows([emptyRow()]);
    const selected = productChoices.find((product) => product.id === productId);
    form.reset({
      employeeCode: employee?.employeeCode ?? "",
      name: employee?.name ?? "",
      designation: employee?.designation ?? "",
      team: employee?.team || selected?.name || "",
      employmentStatus: employee?.employmentStatus ?? "active",
      joiningDate: employee?.joiningDate ?? new Date().toISOString().slice(0, 10),
      monthlyCost: employee ? minorToInput(employee.monthlyCostMinor) : "",
      currency: employee?.currency ?? currency,
    });
    setOpen(true);
  }

  function startCommon(record?: CommonEmployeeCost | null) {
    setEditing(null);
    setEditingCommon(true);
    setEditingCommonRecord(record ?? null);
    setHeadcount(String(record?.headcount ?? 1));
    setRows(record?.allocations.map((slice) => ({ productId: slice.productId, percent: (slice.percentBps / 100).toFixed(2), amount: minorToInput(slice.amountMinor) })) ?? [emptyRow()]);
    form.reset({
      employeeCode: "",
      name: record ? commonEmployeeGroupName(record.name) : "",
      designation: "",
      team: "Common",
      employmentStatus: "active",
      joiningDate: "",
      monthlyCost: record ? minorToInput(record.monthlyCostMinor) : "",
      currency: record?.currency ?? currency,
    });
    setOpen(true);
  }

  async function submitCommon() {
    if (!profile) return;
    const count = Number(headcount);
    const name = form.getValues("name").trim();
    let monthlyCostMinor = 0;
    try {
      if (name.length < 2) throw new Error("Enter a group name.");
      if (name.length > 80) throw new Error("Group name must be 80 characters or fewer.");
      if (!Number.isInteger(count) || count < 1) throw new Error("Enter the number of common employees.");
      monthlyCostMinor = parseMoneyToMinor(form.getValues("monthlyCost"));
      if (monthlyCostMinor < 0) throw new Error("Employee cost cannot be negative.");
    } catch (error) {
      toast.error(errorMessage(error));
      return;
    }
    setPending(true);
    try {
      const allocations = rowsToAllocation({ amountMinor: monthlyCostMinor, expenseType: "shared", method: "percentage", rows, revenueWeights: weights });
      const existing = editingCommonRecord;
      await saveCommonEmployeeCost({
        id: existing?.id ?? "",
        teamId: existing?.teamId,
        financialPeriod: period,
        currency: form.getValues("currency"),
        name,
        headcount: count,
        monthlyCostMinor,
        allocations,
        illustrative: existing?.illustrative ?? false,
        createdAt: existing?.createdAt ?? new Date().toISOString(),
        createdBy: existing?.createdBy ?? profile.id,
      }, profile.id);
      await client.invalidateQueries();
      toast.success(existing ? "Common team updated" : "Common team added");
      setOpen(false);
      setEditingCommon(false);
      setEditingCommonRecord(null);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  async function submit(values: z.infer<typeof schema>) {
    if (!profile) return;
    if (commonMode) {
      await submitCommon();
      return;
    }
    let monthlyCostMinor = 0;
    try {
      monthlyCostMinor = parseMoneyToMinor(values.monthlyCost);
      if (monthlyCostMinor < 0) throw new Error("Employee cost cannot be negative.");
    } catch (error) {
      toast.error(errorMessage(error));
      return;
    }
    setPending(true);
    try {
      const teamProduct = productChoices.find((product) => product.name === values.team);
      await saveEmployee({
        id: editing?.id ?? newId("employees"),
        ...values,
        employeeCode: values.employeeCode.toUpperCase(),
        monthlyCostMinor,
        productIds: editing?.productIds?.length ? editing.productIds : teamProduct ? [teamProduct.id] : profile.productIds.slice(0, 1),
        illustrative: editing?.illustrative ?? false,
        createdAt: editing?.createdAt ?? new Date().toISOString(),
        createdBy: editing?.createdBy ?? profile.id,
      }, profile.id);
      await client.invalidateQueries({ queryKey: ["employees"] });
      toast.success(editing ? "Employee updated" : "Employee added");
      setOpen(false);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  function openAllocation(employee: Employee, existing?: EmployeeAllocation) {
    if (employee.employmentStatus === "inactive" && period >= currentPeriod() && !existing) {
      toast.error("Inactive employees cannot receive a new monthly cost.");
      return;
    }
    setAllocating(employee);
    setRows(existing?.allocations.map((slice) => ({ productId: slice.productId, percent: (slice.percentBps / 100).toFixed(2), amount: minorToInput(slice.amountMinor) })) ?? [emptyRow()]);
  }

  async function saveSplit() {
    if (!profile || !allocating) return;
    setPending(true);
    try {
      const allocationsForEmployee = rowsToAllocation({
        amountMinor: allocating.monthlyCostMinor,
        expenseType: "shared",
        method: "percentage",
        rows,
        revenueWeights: weights,
      });
      if (productHead && allocationsForEmployee.some((slice) => !profile.productIds.includes(slice.productId))) {
        throw new Error("Allocate this employee only to your assigned products.");
      }
      const existing = allocations.data?.find((item) => item.employeeId === allocating.id);
      await saveAllocation({
        id: `${allocating.id}_${period}`,
        employeeId: allocating.id,
        financialPeriod: period,
        currency: allocating.currency,
        monthlyCostMinor: allocating.monthlyCostMinor,
        allocations: allocationsForEmployee,
        illustrative: false,
        createdAt: existing?.createdAt ?? new Date().toISOString(),
        createdBy: existing?.createdBy ?? profile.id,
      }, profile.id);
      await client.invalidateQueries();
      toast.success("Allocation saved");
      setAllocating(null);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  async function carry() {
    if (!profile) return;
    setPending(true);
    try {
      const created = await carryForwardAllocations(currency, previous(period), period, profile.id);
      await client.invalidateQueries();
      toast.success(created === 0 ? "Nothing new to carry forward" : `Carried ${created} active allocations`);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  async function importFile(file: File) {
    try {
      const parsed = await readImportRows(file);
      setImportRows(parsed.filter((row) => Object.values(row).some(Boolean)).map((row) => {
        const next: Record<string, string> = {};
        for (const [key, value] of Object.entries(row)) next[key] = String(value ?? "");
        return next;
      }));
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }

  async function commitImport() {
    if (!profile) return;
    setPending(true);
    let saved = 0;
    try {
      const existing = [...(employees.data ?? await listEmployees())];
      const catalog = products.data ?? await listProducts();
      const parsed = parseEmployeeImportRows(importRows, catalog, currency);
      if (parsed.errors.length > 0) {
        toast.error(parsed.errors.slice(0, 4).join(" "));
        return;
      }
      let skipped = 0;
      for (const row of parsed.employees) {
        const match = findExistingImportMatch(row, existing);
        if (match) {
          skipped += 1;
          continue;
        }
        if (productHead && (row.allocations.length === 0 || row.allocations.some((slice) => !profile.productIds.includes(slice.productId)))) {
          throw new Error("Allocate imported employees only to your assigned products.");
        }
        const id = newId("employees");
        await saveEmployee({
          id,
          employeeCode: row.employeeCode,
          name: row.name,
          designation: row.designation,
          team: row.team,
          employmentStatus: row.employmentStatus,
          joiningDate: row.joiningDate,
          monthlyCostMinor: row.monthlyCostMinor,
          currency: row.currency,
          productIds: [...new Set(row.allocations.map((slice) => slice.productId))],
          illustrative: false,
          createdAt: new Date().toISOString(),
          createdBy: profile.id,
        }, profile.id);
        if (row.allocations.length > 0) {
          await saveAllocation({
            id: `${id}_${period}`,
            employeeId: id,
            financialPeriod: period,
            currency: row.currency,
            monthlyCostMinor: row.monthlyCostMinor,
            allocations: row.allocations,
            illustrative: false,
            createdAt: new Date().toISOString(),
            createdBy: profile.id,
          }, profile.id);
        }
        existing.push({ id, employeeCode: row.employeeCode, name: row.name, team: row.team, designation: row.designation, employmentStatus: row.employmentStatus, joiningDate: row.joiningDate, monthlyCostMinor: row.monthlyCostMinor, currency: row.currency, illustrative: false, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), createdBy: profile.id });
        saved += 1;
      }
      await client.invalidateQueries();
      toast.success(skipped > 0 ? `Imported ${saved} employees. Skipped ${skipped} already on the register.` : `Imported ${saved} employees`);
      setImportRows([]);
    } catch (error) {
      toast.error(saved > 0 ? `Imported ${saved} before an error: ${errorMessage(error)}` : errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  const exportRows = useMemo((): Record<string, string | number>[] => {
    if (!register) {
      const rows = productAllocated.map((employee) => {
        const slice = allocationSliceForProduct(allocationFor(employee.id), productId);
        return {
          "Employee ID": employee.employeeCode,
          Name: employee.name,
          Designation: employee.designation,
          Product: selectedProductName,
          Status: employee.employmentStatus,
          "Allocated cost": majorUnits(slice?.amountMinor ?? 0),
          Currency: currency,
        };
      });
      for (const team of common.data ?? []) {
        const slice = allocationSliceForProduct({ allocations: team.allocations } as EmployeeAllocation, productId);
        if (!slice) continue;
        rows.push({
          "Employee ID": "",
          Name: commonEmployeeGroupName(team.name),
          Designation: `${team.headcount} employees`,
          Product: selectedProductName,
          Status: "active",
          "Allocated cost": majorUnits(slice.amountMinor),
          Currency: currency,
        });
      }
      return rows.sort((a, b) => compareEmployeeCostNames(String(a.Name), String(b.Name)));
    }
    const rows = (employees.data ?? []).map((employee) => ({
      "Employee ID": employee.employeeCode,
      Name: employee.name,
      Designation: employee.designation,
      Product: employee.team,
      Status: employee.employmentStatus,
      "Monthly cost": majorUnits(employee.monthlyCostMinor),
      Currency: employee.currency,
    }));
    for (const team of common.data ?? []) {
      rows.push({
        "Employee ID": "",
        Name: commonEmployeeGroupName(team.name),
        Designation: `${team.headcount} employees`,
        Product: "Common",
        Status: "active",
        "Monthly cost": majorUnits(team.monthlyCostMinor),
        Currency: team.currency,
      });
    }
    return rows.sort((a, b) => compareEmployeeCostNames(String(a.Name), String(b.Name)));
  }, [employees.data, productAllocated, register, productId, selectedProductName, currency, allocations.data, common.data]);

  if (!profile) return null;
  if (!allowed) return <ProductEmployeeCosts profile={profile} />;
  if (employees.isLoading || allocations.isLoading || common.isLoading) return <LoadingBlock />;
  if (employees.error || allocations.error || common.error) return <ErrorNote message={errorMessage(employees.error ?? allocations.error ?? common.error)} />;
  const commonTeams = common.data ?? [];
  const visibleCommon = commonTeams.filter((team) => {
    const slice = allocationSliceForProduct({ allocations: team.allocations } as EmployeeAllocation, productId);
    if (register) return `${commonEmployeeGroupName(team.name)} common`.toLowerCase().includes(search.toLowerCase()) || search.trim() === "";
    return !!slice;
  }).sort((a, b) => compareEmployeeCostNames(commonEmployeeGroupName(a.name), commonEmployeeGroupName(b.name)) || a.id.localeCompare(b.id));
  const commonHeadcount = visibleCommon.reduce((sum, team) => sum + team.headcount, 0);
  const commonAllocatedMinor = visibleCommon.reduce((sum, team) => sum + (allocationSliceForProduct({ allocations: team.allocations } as EmployeeAllocation, productId)?.amountMinor ?? 0), 0);
  const registerRows = [
    ...visibleCommon.map((team) => ({ kind: "common" as const, id: team.id, name: commonEmployeeGroupName(team.name), team })),
    ...filtered.map((employee) => ({ kind: "employee" as const, id: employee.id, name: employee.name, employee })),
  ].sort((a, b) => compareEmployeeCostNames(a.name, b.name) || a.id.localeCompare(b.id));
  const visibleRows = registerRows.slice(page * 25, page * 25 + 25);
  const companySummary = summary.data;

  return (
    <div className="space-y-4">
      {companyRegister && register && companySummary ? (
        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <Mini label="Total employees" value={String(companySummary.employeeCount)} />
          <Mini label="Total employee cost" value={formatMoney(companySummary.totalEmployeeCostMinor, currency)} />
          <Mini label="Allocated" value={formatMoney(companySummary.allocatedEmployeeCostMinor, currency)} />
          <Mini label="Unallocated" value={formatMoney(companySummary.unallocatedEmployeeCostMinor, currency)} />
          <Mini label="Completion" value={formatBps(companySummary.allocationCompletionBps)} />
        </section>
      ) : null}
      {companyRegister && !register ? (
        <section className="grid gap-3 sm:grid-cols-2">
          <Mini label="Employees allocated" value={String(productAllocated.length + commonHeadcount)} />
          <Mini label="Allocated cost" value={formatMoney(allocatedCostMinor + commonAllocatedMinor, currency)} />
        </section>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <input value={search} onChange={(event) => { setSearch(event.target.value); setPage(0); }} placeholder="Search employees" className={`${controlClass} max-w-xs`} />
        {writable ? <Button onClick={() => start()}>Add employee</Button> : null}
        {writable ? <Button variant="secondary" onClick={() => void carry()} disabled={pending}>Carry forward active allocations</Button> : null}
        <Button variant="secondary" onClick={() => exportCsv(`bayiq-employees-${period}${register ? "" : `-${productId}`}.csv`, exportRows)}>Export Excel-ready CSV</Button>
      </div>
      {writable ? (
        <div className="rounded-2xl border border-[#E6E8EF] bg-white p-4 text-sm">
          <p className="font-medium">Import employees</p>
          <p className="mt-1 text-[#667085]">Columns: employeeCode, name, designation, team, employmentStatus, joiningDate, monthlyCost, currency. Optional allocations: BayEngage 80%; BayRewards 20%.</p>
          <input className="mt-3 block text-sm" type="file" accept=".csv,.xlsx" onChange={(event) => { const file = event.target.files?.[0]; if (file) void importFile(file); }} />
          {importRows.length > 0 ? <Button className="mt-3" disabled={pending} onClick={() => void commitImport()}>Import {importRows.length} rows</Button> : null}
        </div>
      ) : null}
      {registerRows.length === 0 ? <EmptyState title={register ? "No employees found" : "No allocated employees"} body={register ? "Add an employee or change the search." : `Nobody has a cost share for ${selectedProductName} in ${period}.`} /> : (
      <div className="overflow-x-auto rounded-2xl border border-[#E6E8EF] bg-white">
        <table className="w-full text-sm">
          <thead className="border-b border-[#E6E8EF] text-left text-xs tracking-wide text-[#667085] uppercase">
            <tr>
              <th className="w-[1%] px-3 py-3 font-medium whitespace-nowrap">ID</th>
              <th className="px-3 py-3 font-medium whitespace-nowrap">Name</th>
              <th className="px-3 py-3 font-medium whitespace-nowrap">Designation</th>
              <th className="px-3 py-3 font-medium whitespace-nowrap">Product</th>
              <th className="px-3 py-3 font-medium whitespace-nowrap">Status</th>
              <th className="w-[1%] px-3 py-3 text-right font-medium whitespace-nowrap">{register ? "Monthly cost" : "Allocated cost"}</th>
              {register || showSharePercent ? <th className={`px-3 py-3 font-medium whitespace-nowrap ${register ? "w-[32%]" : "w-[1%] text-right"}`}>{register ? period : "Share"}</th> : null}
              <th className="w-[1%] px-3 py-3 text-right font-medium whitespace-nowrap"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((row) => {
              if (row.kind === "common") {
                const team = row.team;
                const slice = allocationSliceForProduct({ allocations: team.allocations } as EmployeeAllocation, productId);
                return (
                  <tr key={team.id} className="border-b border-[#F2F4F7] align-middle">
                    <td className="w-[1%] px-3 py-3.5 whitespace-nowrap text-[#667085]">—</td>
                    <td className="px-3 py-3.5 font-medium whitespace-nowrap">{row.name}</td>
                    <td className="px-3 py-3.5 whitespace-nowrap text-[#667085]">—</td>
                    <td className="px-3 py-3.5 whitespace-nowrap">{register ? "Common" : selectedProductName}</td>
                    <td className="px-3 py-3.5 whitespace-nowrap">Active</td>
                    <td className="w-[1%] px-3 py-3.5 text-right tabular-nums whitespace-nowrap">{formatMoney(register ? team.monthlyCostMinor : slice?.amountMinor ?? 0, currency)}</td>
                    {register || showSharePercent ? (
                    <td className={`px-3 py-3.5 ${register ? "w-[32%]" : "w-[1%] text-right tabular-nums whitespace-nowrap"}`}>
                      {register ? <AllocationPills allocations={team.allocations} productName={(id) => products.data?.find((product) => product.id === id)?.name ?? id} /> : `${((slice?.percentBps ?? 0) / 100).toFixed(0)}%`}
                    </td>
                    ) : null}
                    <td className="w-[1%] px-3 py-3.5 text-right whitespace-nowrap">
                      {writable ? <button type="button" className="text-[#344054]" onClick={() => startCommon(team)}>Edit</button> : null}
                    </td>
                  </tr>
                );
              }
              const employee = row.employee;
              const allocation = allocations.data?.find((item) => item.employeeId === employee.id);
              const slice = allocationSliceForProduct(allocation, productId);
              return (
                <tr key={employee.id} className="border-b border-[#F2F4F7] align-middle">
                  <td className="w-[1%] px-3 py-3.5 whitespace-nowrap text-[#667085]">{employee.employeeCode || "—"}</td>
                  <td className="px-3 py-3.5 font-medium whitespace-nowrap">{employee.name}</td>
                  <td className="px-3 py-3.5">{employee.designation || "—"}</td>
                  <td className="px-3 py-3.5 whitespace-nowrap">{register ? employee.team : selectedProductName}</td>
                  <td className="px-3 py-3.5 whitespace-nowrap">{EMPLOYMENT_LABEL[employee.employmentStatus]}</td>
                  <td className="w-[1%] px-3 py-3.5 text-right tabular-nums whitespace-nowrap">{formatMoney(register ? employee.monthlyCostMinor : slice?.amountMinor ?? 0, register ? employee.currency : currency)}</td>
                  {register || showSharePercent ? (
                  <td className={`px-3 py-3.5 ${register ? "w-[32%]" : "w-[1%] text-right tabular-nums whitespace-nowrap"}`}>
                    {register ? <AllocationPills allocations={allocation?.allocations ?? []} productName={(id) => products.data?.find((product) => product.id === id)?.name ?? id} /> : `${((slice?.percentBps ?? 0) / 100).toFixed(0)}%`}
                  </td>
                  ) : null}
                  <td className="w-[1%] px-3 py-3.5 text-right whitespace-nowrap">
                    {writable ? (
                      <div className="inline-flex items-center justify-end gap-3">
                        <button type="button" className="text-[#344054]" onClick={() => start(employee)}>Edit</button>
                        <button type="button" className="text-[#6D28D9]" onClick={() => openAllocation(employee, allocation)}>Allocate</button>
                      </div>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      )}
      <Pagination page={page} pageCount={Math.max(1, Math.ceil(registerRows.length / 25))} total={registerRows.length} onPage={setPage} />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader title={editingCommon ? "Edit common employees" : editing ? "Edit employee" : "Add employee"} description={commonMode ? "Common employees are stored as one headcount. Monthly cost is the total amount allocated across products." : "Monthly cost is the amount available to allocate. Inactive employees are skipped when creating new months."} />
          <form className="grid gap-4 md:grid-cols-2" onSubmit={(event) => { if (commonMode) { event.preventDefault(); void submitCommon(); return; } void form.handleSubmit((values) => void submit(values))(event); }}>
            {commonMode ? (
              <>
                {!editingCommon ? (
                  <Field label="Product" error={form.formState.errors.team?.message}>
                    <select className={controlClass} {...form.register("team")}>
                      <option value="">Select a product</option>
                      {productChoices.map((product) => <option key={product.id} value={product.name}>{product.name}</option>)}
                      <option value="Common">Common</option>
                    </select>
                  </Field>
                ) : null}
                <Field label="Name"><input className={controlClass} {...form.register("name")} /></Field>
                <Field label="Number of Employees"><input className={controlClass} inputMode="numeric" value={headcount} onChange={(event) => setHeadcount(event.target.value)} /></Field>
                <Field label="Monthly cost"><input className={controlClass} {...form.register("monthlyCost")} /></Field>
                <Field label="Currency"><select className={controlClass} {...form.register("currency")}>{CURRENCIES.map((item) => <option key={item}>{item}</option>)}</select></Field>
              </>
            ) : (
              <>
                <Field label="Employee ID" error={form.formState.errors.employeeCode?.message}><input className={controlClass} {...form.register("employeeCode")} /></Field>
                <Field label="Name" error={form.formState.errors.name?.message}><input className={controlClass} {...form.register("name")} /></Field>
                <Field label="Designation" error={form.formState.errors.designation?.message}><input className={controlClass} {...form.register("designation")} /></Field>
                <Field label="Product" error={form.formState.errors.team?.message}>
                  <select className={controlClass} {...form.register("team")}>
                    <option value="">Select a product</option>
                    {productChoices.map((product) => <option key={product.id} value={product.name}>{product.name}</option>)}
                    {!editing ? <option value="Common">Common</option> : null}
                    {editing?.team && !productChoices.some((product) => product.name === editing.team) ? <option value={editing.team}>{editing.team}</option> : null}
                  </select>
                </Field>
                <Field label="Status"><select className={controlClass} {...form.register("employmentStatus")}>{EMPLOYMENT_STATUSES.map((status) => <option key={status} value={status}>{EMPLOYMENT_LABEL[status]}</option>)}</select></Field>
                <Field label="Joining date" error={form.formState.errors.joiningDate?.message}><input type="date" className={controlClass} {...form.register("joiningDate")} /></Field>
                <Field label="Monthly cost" error={form.formState.errors.monthlyCost?.message}><input className={controlClass} {...form.register("monthlyCost")} /></Field>
                <Field label="Currency"><select className={controlClass} {...form.register("currency")}>{CURRENCIES.map((item) => <option key={item}>{item}</option>)}</select></Field>
              </>
            )}
            {commonMode ? <div className="md:col-span-2"><AllocationEditor products={productChoices} amountMinor={safeCommonMonthlyCost(form.watch("monthlyCost"))} expenseType="shared" method="percentage" onMethod={() => undefined} rows={rows} onRows={setRows} revenueWeights={weights} /></div> : null}
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => { setOpen(false); setEditingCommon(false); setEditingCommonRecord(null); }}>Cancel</Button>
              <Button disabled={pending} type="submit">{pending ? "Saving…" : commonMode ? "Save common employees" : "Save employee"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog open={!!allocating} onOpenChange={(next) => { if (!next) setAllocating(null); }}>
        <DialogContent>
          <DialogHeader title={`Allocate ${allocating?.name ?? ""}`} description={`${period} · ${allocating ? formatMoney(allocating.monthlyCostMinor, allocating.currency) : ""} · percentages must total 100.`} />
          {allocating ? <AllocationEditor products={productChoices} amountMinor={allocating.monthlyCostMinor} expenseType="shared" method="percentage" onMethod={() => undefined} rows={rows} onRows={setRows} revenueWeights={weights} /> : null}
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setAllocating(null)}>Cancel</Button>
            <Button disabled={pending} onClick={() => void saveSplit()}>{pending ? "Saving…" : "Save allocation"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ProductEmployeeCosts({ profile }: { profile: UserProfile }) {
  const { currency, period, productId } = useFilters();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const productIds = employeeShareProductIds(profile, productId);
  const products = useQuery({ queryKey: ["products"], queryFn: listProducts });
  const lines = useQuery({
    queryKey: ["employee-shares", currency, period, productIds.join("|")],
    queryFn: () => listEmployeeCostLines(currency, period, productIds),
    enabled: productIds.length > 0,
  });
  const productName = (id: string) => products.data?.find((product) => product.id === id)?.name ?? id;
  const filtered = (lines.data ?? []).filter((line) => {
    const designation = visibleEmployeeCostDesignation(line, canViewCommonHeadcount(profile.role));
    return `${line.name} ${line.employeeCode} ${designation} ${productName(line.productId)}`.toLowerCase().includes(search.toLowerCase());
  }).sort((a, b) => compareEmployeeCostNames(a.name, b.name) || productName(a.productId).localeCompare(productName(b.productId), undefined, { sensitivity: "base" }) || a.id.localeCompare(b.id));
  const visible = filtered.slice(page * 25, page * 25 + 25);
  const people = new Set((lines.data ?? []).map((line) => line.employeeId)).size;
  const allocatedAll = (lines.data ?? []).reduce((sum, line) => sum + line.amountMinor, 0);
  const exportRows = filtered.map((line) => ({
    "Employee ID": line.employeeCode,
    Name: line.name,
    Designation: visibleEmployeeCostDesignation(line, canViewCommonHeadcount(profile.role)),
    Product: productName(line.productId),
    Status: line.employmentStatus,
    "Allocated cost": majorUnits(line.amountMinor),
    Currency: line.currency,
  }));

  if (profile.productIds.length === 0) {
    return <EmptyState title="Employee costs are restricted" body="Your account is not assigned to a product. Admin and HR / Finance can open the full payroll register." />;
  }
  if (productIds.length === 0) {
    if (!isProductHead(profile.role)) {
      return <EmptyState title="Named employee costs are restricted" body="Viewers can see product employee-cost totals on the dashboard. Individual names and shares stay with Admin, HR / Finance, and assigned Product Heads." />;
    }
    return <EmptyState title="Employee costs are restricted" body="You can view employee cost shares only for your assigned products." />;
  }
  if (lines.isLoading) return <LoadingBlock />;
  if (lines.error) return <ErrorNote message={errorMessage(lines.error)} />;

  return (
    <div className="space-y-4">
      <section className="grid gap-3 sm:grid-cols-2">
        <Mini label={productId === "all" ? "People allocated to your products" : "Employees allocated"} value={String(people)} />
        <Mini label="Allocated cost" value={formatMoney(allocatedAll, currency)} />
      </section>
      <p className="text-sm text-[#667085]">Each amount is the share allocated to {productId === "all" ? "your products" : productName(productId)} for {period}. Other products' shares and full salaries are not included.</p>
      <div className="flex flex-wrap gap-2">
        <input value={search} onChange={(event) => { setSearch(event.target.value); setPage(0); }} placeholder="Search employees" className={`${controlClass} max-w-xs`} />
        <Button variant="secondary" onClick={() => exportCsv(`bayiq-employee-shares-${period}.csv`, exportRows)}>Export Excel-ready CSV</Button>
      </div>
      {filtered.length === 0 ? <EmptyState title="No allocated employees" body="Nobody has a cost share for your products in this month." /> : (
        <div className="overflow-x-auto rounded-2xl border border-[#E6E8EF] bg-white">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="border-b border-[#E6E8EF] text-left text-xs tracking-wide text-[#667085] uppercase">
              <tr>{["ID", "Name", "Designation", "Product", "Status", "Allocated cost"].map((label) => <th key={label} className={label === "Allocated cost" ? "w-[1%] px-3 py-3 text-right font-medium whitespace-nowrap" : "px-3 py-3 font-medium"}>{label}</th>)}</tr>
            </thead>
            <tbody>
              {visible.map((line) => (
                <tr key={line.id} className="border-b border-[#F2F4F7]">
                  <td className="px-3 py-3">{line.employeeCode}</td>
                  <td className="px-3 py-3 font-medium">{line.name}</td>
                  <td className="px-3 py-3">{visibleEmployeeCostDesignation(line, canViewCommonHeadcount(profile.role)) || "—"}</td>
                  <td className="px-3 py-3">{productName(line.productId)}</td>
                  <td className="px-3 py-3">{EMPLOYMENT_LABEL[line.employmentStatus]}</td>
                  <td className="w-[1%] px-3 py-3 text-right tabular-nums whitespace-nowrap">{formatMoney(line.amountMinor, line.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination page={page} pageCount={Math.max(1, Math.ceil(filtered.length / 25))} total={filtered.length} onPage={setPage} />
    </div>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return <article className="rounded-2xl border border-[#E6E8EF] bg-white p-4"><p className="text-xs text-[#667085]">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums">{value}</p></article>;
}

function AllocationPills({ allocations, productName }: { allocations: { productId: string; percentBps: number }[]; productName: (id: string) => string }) {
  if (allocations.length === 0) return <span className="text-[#667085]">Not allocated</span>;
  return (
    <div className="flex flex-wrap gap-1.5">
      {allocations.map((item) => (
        <span key={item.productId} className="inline-flex items-center rounded-md border border-[#E6E8EF] bg-[#F8F9FC] px-2 py-0.5 text-xs leading-5 whitespace-nowrap text-[#344054]">
          {productName(item.productId)} {(item.percentBps / 100).toFixed(0)}%
        </span>
      ))}
    </div>
  );
}

function previous(period: string) {
  const [year, month] = period.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 2, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function safeCommonMonthlyCost(monthlyCost: string): number | null {
  try {
    const amountMinor = parseMoneyToMinor(monthlyCost);
    return amountMinor < 0 ? null : amountMinor;
  } catch {
    return null;
  }
}
