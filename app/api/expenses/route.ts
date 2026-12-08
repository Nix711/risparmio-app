import { NextResponse } from "next/server";
import { authedRoute, parseBody, parseQuery } from "@/lib/api/route";
import { serializeMoney } from "@/lib/money";
import { createExpense, listExpenses } from "@/lib/services/expenses";
import { createExpenseSchema, encodeExpenseCursor, listExpensesQuerySchema } from "@/lib/validations/expense";

/** `{ items, nextCursor }`: per la pagina dopo si rimanda nextCursor come `cursor`; è null all'ultima. */
export const GET = authedRoute("Errore nel recupero delle transazioni", async ({ request, userId }) => {
  const { limit, cursor, ...filters } = parseQuery(request, listExpensesQuerySchema);
  const { items, nextCursor } = await listExpenses(userId, filters, { limit, cursor });

  return NextResponse.json({
    items: serializeMoney(items),
    nextCursor: nextCursor && encodeExpenseCursor(nextCursor),
  });
});

export const POST = authedRoute("Errore nella creazione della transazione", async ({ request, userId }) => {
  const expense = await createExpense(userId, await parseBody(request, createExpenseSchema));

  return NextResponse.json(serializeMoney(expense), { status: 201 });
});
