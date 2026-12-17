import { getFirestore } from "firebase-admin/firestore";
import { buildPeriodSummary, productView, summaryDocId, summaryInputFromPlain } from "../../shared/finance";

export async function recomputePeriod(currency: string, financialPeriod: string): Promise<void> {
  const db = getFirestore();
  const settings = await db.collection("settings").doc("app").get();
  if (settings.data()?.seedInProgress === true) return;
  const [products, revenues, expenses, infrastructure, allocations, employees] = await Promise.all([
    db.collection("products").get(),
    db.collection("revenue").where("currency", "==", currency).where("financialPeriod", "==", financialPeriod).get(),
    db.collection("expenses").where("currency", "==", currency).where("financialPeriod", "==", financialPeriod).get(),
    db.collection("infrastructure_costs").where("currency", "==", currency).where("financialPeriod", "==", financialPeriod).get(),
    db.collection("employee_allocations").where("currency", "==", currency).where("financialPeriod", "==", financialPeriod).get(),
    db.collection("employees").get(),
  ]);
  const productRows = products.docs.map((item) => ({ id: item.id, ...(item.data() as { status: string; archived: boolean }) }));
  const revenueRows = revenues.docs.map((item) => ({ id: item.id, ...(item.data() as { productId: string; amountMinor: number; status: "posted" | "void" }) }));
  const expenseRows = expenses.docs.map((item) => {
    const data = item.data() as { amountMinor: number; categoryId: string; status: "posted" | "void"; allocations: { productId: string; amountMinor: number }[] };
    return { id: item.id, amountMinor: data.amountMinor, categoryId: data.categoryId, status: data.status, allocations: data.allocations ?? [] };
  });
  const infraRows = infrastructure.docs.map((item) => {
    const data = item.data() as { amountMinor: number; infraCategory: string; status: "posted" | "void"; allocations: { productId: string; amountMinor: number }[] };
    return { id: item.id, amountMinor: data.amountMinor, infraCategory: data.infraCategory, status: data.status, allocations: data.allocations ?? [] };
  });
  const allocationRows = allocations.docs.map((item) => {
    const data = item.data() as { employeeId: string; monthlyCostMinor: number; allocations: { productId: string; amountMinor: number }[] };
    return { id: item.id, employeeId: data.employeeId, monthlyCostMinor: data.monthlyCostMinor, allocations: data.allocations ?? [] };
  });
  const employeeRows = employees.docs.map((item) => {
    const data = item.data() as { employmentStatus: "active" | "inactive"; monthlyCostMinor: number };
    return { id: item.id, employmentStatus: data.employmentStatus, monthlyCostMinor: data.monthlyCostMinor };
  });
  const body = buildPeriodSummary(summaryInputFromPlain({
    financialPeriod,
    products: productRows,
    revenues: revenueRows,
    expenses: expenseRows,
    infrastructure: infraRows,
    employeeAllocations: allocationRows,
    employees: employeeRows,
  }));
  const postedSources = [...revenues.docs, ...expenses.docs, ...infrastructure.docs].filter((item) => item.data().status === "posted");
  const illustrative = postedSources.length > 0 && postedSources.every((item) => item.data().illustrative === true) && allocations.docs.every((item) => item.data().illustrative === true);
  const updatedAt = new Date().toISOString();
  const batch = db.batch();
  batch.set(db.collection("financial_summaries").doc(summaryDocId(currency, financialPeriod, null)), {
    ...body,
    currency,
    financialPeriod,
    scope: "company",
    productId: null,
    illustrative,
    updatedAt,
  });
  for (const product of productRows) {
    batch.set(db.collection("financial_summaries").doc(summaryDocId(currency, financialPeriod, product.id)), {
      ...productView(body, product.id),
      currency,
      financialPeriod,
      scope: "product",
      productId: product.id,
      illustrative,
      updatedAt,
    });
  }
  await batch.commit();
}
