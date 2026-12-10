import { describe, expect, it } from "vitest";
import {
  createExpenseSchema,
  encodeExpenseCursor,
  expenseFiltersSchema,
  listExpensesQuerySchema,
  MAX_EXPENSES_PAGE_SIZE,
  updateExpenseSchema,
} from "./expense";

const valid = { amount: 19.99, categoryId: "cat-1", date: "2026-10-08" };

describe("createExpenseSchema", () => {
  it("accetta un movimento minimo e lo considera una spesa", () => {
    const result = createExpenseSchema.parse(valid);
    expect(result.type).toBe("expense");
  });

  it("accetta un'entrata", () => {
    expect(createExpenseSchema.parse({ ...valid, type: "income" }).type).toBe("income");
  });

  it("rifiuta un tipo diverso da spesa o entrata", () => {
    expect(createExpenseSchema.safeParse({ ...valid, type: "transfer" }).success).toBe(false);
  });

  it("richiede una categoria", () => {
    const result = createExpenseSchema.safeParse({ ...valid, categoryId: "" });
    expect(result.error?.issues[0].message).toBe("Seleziona una categoria");
  });

  it("applica i vincoli sugli importi", () => {
    expect(createExpenseSchema.safeParse({ ...valid, amount: 0 }).success).toBe(false);
    expect(createExpenseSchema.safeParse({ ...valid, amount: 10.999 }).success).toBe(false);
  });

  it("accetta la data come stringa o come Date", () => {
    expect(createExpenseSchema.safeParse(valid).success).toBe(true);
    expect(createExpenseSchema.safeParse({ ...valid, date: new Date() }).success).toBe(true);
  });

  // BUG: qualunque stringa passa; new Date("ciao") dà Invalid Date e la route risponde 500 invece di 400
  it.fails("rifiuta una data che non è una data", () => {
    expect(createExpenseSchema.safeParse({ ...valid, date: "ciao" }).success).toBe(false);
  });
});

describe("updateExpenseSchema", () => {
  it("accetta un aggiornamento vuoto", () => {
    expect(updateExpenseSchema.safeParse({}).success).toBe(true);
  });

  it("valida i campi presenti", () => {
    expect(updateExpenseSchema.safeParse({ amount: -1 }).success).toBe(false);
  });

  // BUG: .partial() mantiene il default di type, quindi un PUT con il solo importo
  // trasforma un'entrata in una spesa. La UI oggi manda sempre type e non se ne accorge.
  it.fails("non cambia il tipo se il tipo non viene inviato", () => {
    expect(updateExpenseSchema.parse({ amount: 10 })).not.toHaveProperty("type");
  });
});

describe("expenseFiltersSchema", () => {
  it("converte in numeri i parametri dell'URL e scarta quelli che non conosce", () => {
    expect(expenseFiltersSchema.parse({ month: "10", year: "2026", type: "income", add: "true" })).toEqual({
      month: 10,
      year: 2026,
      type: "income",
    });
  });

  it("senza parametri non filtra", () => {
    expect(expenseFiltersSchema.parse({})).toEqual({});
  });

  it.each([
    ["un mese fuori dall'anno", { month: "13" }, "Mese non valido"],
    ["un mese che non è un numero", { month: "ottobre" }, "Mese non valido"],
    ["un mese vuoto", { month: "" }, "Mese non valido"],
    ["un mese con i decimali", { month: "1.5" }, "Mese non valido"],
    ["un anno di due cifre", { year: "26" }, "Anno non valido"],
    ["un tipo sconosciuto", { type: "transfer" }, "Tipo non valido"],
    ["una categoria vuota", { categoryId: "" }, "Categoria non valida"],
  ])("rifiuta %s", (_, query, message) => {
    expect(expenseFiltersSchema.safeParse(query).error?.issues[0].message).toBe(message);
  });
});

describe("listExpensesQuerySchema", () => {
  it("accetta i filtri insieme alla pagina", () => {
    expect(listExpensesQuerySchema.parse({ month: "10", year: "2026", limit: "20" })).toEqual({
      month: 10,
      year: 2026,
      limit: 20,
    });
  });

  it(`accetta da 1 a ${MAX_EXPENSES_PAGE_SIZE} movimenti per pagina`, () => {
    expect(listExpensesQuerySchema.safeParse({ limit: "1" }).success).toBe(true);
    expect(listExpensesQuerySchema.safeParse({ limit: String(MAX_EXPENSES_PAGE_SIZE) }).success).toBe(true);
    expect(listExpensesQuerySchema.safeParse({ limit: "0" }).success).toBe(false);
    expect(listExpensesQuerySchema.safeParse({ limit: String(MAX_EXPENSES_PAGE_SIZE + 1) }).success).toBe(false);
  });

  it("restituisce il cursore com'era prima di diventare una stringa", () => {
    const cursor = { date: new Date("2026-10-05T00:00:00.000Z"), id: "cmabc123" };

    expect(listExpensesQuerySchema.parse({ cursor: encodeExpenseCursor(cursor) }).cursor).toEqual(cursor);
  });

  it.each([
    ["che non è base64", "%%%"],
    ["che non contiene JSON", Buffer.from("ciao").toString("base64url")],
    ["con una data non valida", Buffer.from(JSON.stringify(["ieri", "cmabc123"])).toString("base64url")],
    ["senza id", Buffer.from(JSON.stringify(["2026-10-05T00:00:00.000Z", ""])).toString("base64url")],
    ["che non è una lista", Buffer.from(JSON.stringify({ id: "cmabc123" })).toString("base64url")],
  ])("rifiuta un cursore %s", (_, cursor) => {
    expect(listExpensesQuerySchema.safeParse({ cursor }).error?.issues[0].message).toBe("Cursore non valido");
  });
});
