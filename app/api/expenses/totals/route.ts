import { NextResponse } from "next/server";
import { authedRoute, parseQuery } from "@/lib/api/route";
import { serializeMoney } from "@/lib/money";
import { getExpenseTotals } from "@/lib/services/expenses";
import { expenseFiltersSchema } from "@/lib/validations/expense";

/**
 * `{ expense, income }`: i totali dei movimenti con gli stessi filtri di GET /api/expenses.
 * La pagina dei movimenti ne carica solo una parte, quindi i totali non può sommarli da sé.
 */
export const GET = authedRoute("Errore nel calcolo dei totali", async ({ request, userId }) => {
  const totals = await getExpenseTotals(userId, parseQuery(request, expenseFiltersSchema));

  return NextResponse.json(serializeMoney(totals));
});
