import { z } from "zod";
import { positiveAmount } from "./money";

export const transactionTypeSchema = z.enum(["expense", "income"], "Tipo non valido");

export const createExpenseSchema = z.object({
  amount: positiveAmount(),
  description: z.string().optional(),
  categoryId: z.string().min(1, "Seleziona una categoria"),
  date: z.string().or(z.date()),
  type: transactionTypeSchema.default("expense"),
});

export const updateExpenseSchema = createExpenseSchema.partial();

/** Quanti movimenti può chiedere al massimo una pagina di GET /api/expenses. */
export const MAX_EXPENSES_PAGE_SIZE = 100;

/** Un intero letto dall'URL, dove ogni valore arriva come stringa. */
function integerParam(message: string, min: number, max: number) {
  return z.coerce.number(message).int(message).min(min, message).max(max, message);
}

/** I filtri dei movimenti, come parametri dell'URL di GET /api/expenses e /api/expenses/totals. */
export const expenseFiltersSchema = z.object({
  /** Filtra solo insieme a `year`. */
  month: integerParam("Mese non valido", 1, 12).optional(),
  // Da 1900: new Date() leggerebbe gli anni da 0 a 99 come 1900-1999
  year: integerParam("Anno non valido", 1900, 2100).optional(),
  categoryId: z.string().min(1, "Categoria non valida").optional(),
  type: transactionTypeSchema.optional(),
});

/** Dove riprende la pagina successiva: data e id dell'ultimo movimento della pagina. */
export interface ExpenseCursor {
  date: Date;
  id: string;
}

/** Il cursore viaggia come stringa opaca: il client lo rimanda così com'è, senza leggerlo. */
export function encodeExpenseCursor({ date, id }: ExpenseCursor) {
  return Buffer.from(JSON.stringify([date.toISOString(), id])).toString("base64url");
}

function decodeExpenseCursor(value: string): ExpenseCursor | null {
  try {
    const [iso, id] = JSON.parse(Buffer.from(value, "base64url").toString());
    const date = new Date(iso);
    if (typeof iso !== "string" || typeof id !== "string" || id === "" || Number.isNaN(date.getTime())) {
      return null;
    }
    return { date, id };
  } catch {
    return null;
  }
}

/** I parametri di GET /api/expenses: i filtri e la pagina. Senza `limit` restituisce tutti i movimenti. */
export const listExpensesQuerySchema = expenseFiltersSchema.extend({
  limit: integerParam("Numero di movimenti per pagina non valido", 1, MAX_EXPENSES_PAGE_SIZE).optional(),
  cursor: z
    .string()
    .transform((value, ctx) => {
      const cursor = decodeExpenseCursor(value);
      if (!cursor) {
        ctx.addIssue({ code: "custom", message: "Cursore non valido" });
        return z.NEVER;
      }
      return cursor;
    })
    .optional(),
});

export type TransactionType = z.infer<typeof transactionTypeSchema>;
export type CreateExpenseInput = z.infer<typeof createExpenseSchema>;
export type UpdateExpenseInput = z.infer<typeof updateExpenseSchema>;
export type ExpenseFilters = z.infer<typeof expenseFiltersSchema>;
