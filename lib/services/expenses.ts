import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type {
  CreateExpenseInput,
  ExpenseCursor,
  ExpenseFilters,
  TransactionType,
  UpdateExpenseInput,
} from "@/lib/validations/expense";
import { assertUsableCategory } from "./categories";
import { notFoundIfMissing } from "./errors";

/** Una pagina di movimenti: al massimo `limit`, dopo `cursor` se c'è. Senza `limit`, tutti. */
export interface ExpensePageRequest {
  limit?: number;
  cursor?: ExpenseCursor;
}

function filtersWhere(userId: string, { month, year, categoryId, type }: ExpenseFilters): Prisma.ExpenseWhereInput {
  return {
    userId,
    ...(month !== undefined && year !== undefined && {
      date: { gte: new Date(year, month - 1, 1), lte: new Date(year, month, 0, 23, 59, 59) },
    }),
    ...(categoryId && { categoryId }),
    ...(type && { type }),
  };
}

/**
 * I movimenti dell'utente, dal più recente, con la loro categoria. Con `limit` ne restituisce al
 * massimo tanti e, se ce ne sono altri, il cursore da cui riprendere. La pagina dopo riparte dalla
 * data e dall'id dell'ultimo movimento, non da un numero di righe da saltare: un movimento
 * aggiunto o cancellato nel frattempo non fa saltare né ripetere righe.
 */
export async function listExpenses(
  userId: string,
  filters: ExpenseFilters = {},
  { limit, cursor }: ExpensePageRequest = {}
) {
  const expenses = await prisma.expense.findMany({
    where: {
      ...filtersWhere(userId, filters),
      ...(cursor && { OR: [{ date: { lt: cursor.date } }, { date: cursor.date, id: { lt: cursor.id } }] }),
    },
    include: { category: true },
    // A parità di data decide l'id: con un ordine senza pari ogni movimento ha un solo posto fra le pagine
    orderBy: [{ date: "desc" }, { id: "desc" }],
    // Uno in più del necessario, per sapere se c'è una pagina dopo
    take: limit === undefined ? undefined : limit + 1,
  });

  if (limit === undefined || expenses.length <= limit) {
    return { items: expenses, nextCursor: null };
  }

  const items = expenses.slice(0, limit);
  const last = items[items.length - 1];
  return { items, nextCursor: { date: last.date, id: last.id } satisfies ExpenseCursor };
}

/** Il totale delle spese e quello delle entrate fra i movimenti che rispettano i filtri, sommati dal database. */
export async function getExpenseTotals(userId: string, filters: ExpenseFilters = {}) {
  const sums = await prisma.expense.groupBy({
    by: ["type"],
    where: filtersWhere(userId, filters),
    _sum: { amount: true },
  });

  const total = (type: TransactionType) =>
    sums.find((sum) => sum.type === type)?._sum.amount ?? new Prisma.Decimal(0);

  return { expense: total("expense"), income: total("income") };
}

export async function createExpense(userId: string, { amount, description, categoryId, date, type }: CreateExpenseInput) {
  await assertUsableCategory(userId, categoryId);

  return prisma.expense.create({
    data: { amount, description, categoryId, date: new Date(date), type, userId },
    include: { category: true },
  });
}

/** Aggiorna solo i campi presenti in `input`: per Prisma un campo undefined resta com'è. */
export async function updateExpense(userId: string, id: string, input: UpdateExpenseInput) {
  const { amount, description, categoryId, date, type } = input;
  if (categoryId !== undefined) {
    await assertUsableCategory(userId, categoryId);
  }

  try {
    return await prisma.expense.update({
      // userId nella scrittura stessa: il movimento di un altro utente risulta inesistente
      where: { id, userId },
      data: { amount, description, categoryId, type, date: date === undefined ? undefined : new Date(date) },
      include: { category: true },
    });
  } catch (error) {
    throw notFoundIfMissing(error, "Spesa non trovata");
  }
}

export async function deleteExpense(userId: string, id: string) {
  try {
    await prisma.expense.delete({ where: { id, userId } });
  } catch (error) {
    throw notFoundIfMissing(error, "Spesa non trovata");
  }
}
