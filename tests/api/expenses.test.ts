import { describe, expect, it } from "vitest";
import { DELETE, PUT } from "@/app/api/expenses/[id]/route";
import { GET, POST } from "@/app/api/expenses/route";
import { GET as GET_TOTALS } from "@/app/api/expenses/totals/route";
import { decrypt } from "@/lib/encryption";
import { prisma } from "@/lib/prisma";
import { MAX_EXPENSES_PAGE_SIZE } from "@/lib/validations/expense";
import { createCategory, createExpense, createUser } from "../helpers/factories";
import { storedDescription } from "../helpers/raw";
import { jsonRequest, routeContext } from "../helpers/request";
import { signInAs } from "../helpers/session";

type ExpenseResponse = {
  id: string;
  amount: number;
  description: string | null;
  type: string;
  category: { name: string };
};

/** Due utenti con una categoria ciascuno; la sessione è del primo. */
async function seedTwoUsers() {
  const [me, other] = await Promise.all([createUser(), createUser()]);
  const [myCategory, otherCategory] = await Promise.all([
    createCategory({ name: "Spesa", userId: me.id }),
    createCategory({ name: "Spesa", userId: other.id }),
  ]);
  signInAs(me);
  return { me, other, myCategory, otherCategory };
}

type ExpensePage = { items: ExpenseResponse[]; nextCursor: string | null };

/** GET /api/expenses con questi parametri: lo status e il corpo. */
async function getExpenses(query = "") {
  const response = await GET(jsonRequest("GET", `/api/expenses${query}`));
  return { status: response.status, body: await response.json() };
}

/** Le descrizioni dei movimenti, nell'ordine della risposta. */
function descriptions(page: ExpensePage) {
  return page.items.map(({ description }) => description);
}

/** Tutte le pagine di GET /api/expenses, seguendo i cursori fino all'ultima: le descrizioni di ognuna. */
async function allPages(query: string) {
  const pages: (string | null)[][] = [];
  let cursor: string | null = null;
  do {
    const { body }: { body: ExpensePage } = await getExpenses(cursor ? `${query}&cursor=${cursor}` : query);
    pages.push(descriptions(body));
    cursor = body.nextCursor;
  } while (cursor);
  return pages;
}

describe("GET /api/expenses", () => {
  it("risponde 401 senza sessione", async () => {
    const response = await GET(jsonRequest("GET", "/api/expenses"));

    expect(response.status).toBe(401);
  });

  it("restituisce solo i movimenti dell'utente, dal più recente, con importi numerici e descrizioni in chiaro", async () => {
    const { me, other, myCategory, otherCategory } = await seedTwoUsers();
    await createExpense({ userId: me.id, categoryId: myCategory.id, amount: "12.50", date: "2026-10-01", description: "Mercato" });
    await createExpense({ userId: me.id, categoryId: myCategory.id, amount: "40.00", date: "2026-10-05", description: "Benzina" });
    await createExpense({ userId: other.id, categoryId: otherCategory.id, amount: "99.00", date: "2026-10-03", description: "Non mia" });

    const { status, body } = await getExpenses();

    expect(status).toBe(200);
    expect(body.items.map(({ description, amount }: ExpenseResponse) => ({ description, amount }))).toEqual([
      { description: "Benzina", amount: 40 },
      { description: "Mercato", amount: 12.5 },
    ]);
    expect(body.items[0].category.name).toBe("Spesa");
    expect(body.nextCursor).toBeNull();
  });

  it("filtra per mese, compresi il primo e l'ultimo giorno", async () => {
    const { me, myCategory } = await seedTwoUsers();
    for (const date of ["2026-09-30", "2026-10-01", "2026-10-31", "2026-11-01"]) {
      await createExpense({ userId: me.id, categoryId: myCategory.id, amount: "1.00", date, description: date });
    }

    const { body } = await getExpenses("?month=10&year=2026");

    expect(descriptions(body)).toEqual(["2026-10-31", "2026-10-01"]);
  });

  it("filtra per tipo e per categoria", async () => {
    const { me, myCategory } = await seedTwoUsers();
    const salary = await createCategory({ name: "Stipendio", userId: me.id });
    await createExpense({ userId: me.id, categoryId: myCategory.id, amount: "30.00", date: "2026-10-02", description: "Spesa" });
    await createExpense({ userId: me.id, categoryId: salary.id, amount: "1500.00", date: "2026-10-01", type: "income", description: "Stipendio" });

    const byType = await getExpenses("?type=income");
    const byCategory = await getExpenses(`?categoryId=${myCategory.id}`);

    expect(descriptions(byType.body)).toEqual(["Stipendio"]);
    expect(descriptions(byCategory.body)).toEqual(["Spesa"]);
  });

  it.each([
    ["un mese che non esiste", "?month=13&year=2026", "Mese non valido"],
    ["un tipo sconosciuto", "?type=transfer", "Tipo non valido"],
    ["una pagina vuota", "?limit=0", "Numero di movimenti per pagina non valido"],
    [`più di ${MAX_EXPENSES_PAGE_SIZE} movimenti per pagina`, `?limit=${MAX_EXPENSES_PAGE_SIZE + 1}`, "Numero di movimenti per pagina non valido"],
    ["un cursore non valido", "?limit=2&cursor=ciao", "Cursore non valido"],
  ])("risponde 400 con %s", async (_, query, error) => {
    await seedTwoUsers();

    expect(await getExpenses(query)).toEqual({ status: 400, body: { error } });
  });
});

describe("paginazione di GET /api/expenses", () => {
  /** Un movimento dell'utente per ogni data, descritto con la sua data. */
  async function seedDays(dates: string[]) {
    const { me, myCategory, ...rest } = await seedTwoUsers();
    for (const date of dates) {
      await createExpense({ userId: me.id, categoryId: myCategory.id, amount: "1.00", date, description: date });
    }
    return { me, myCategory, ...rest };
  }

  const FIVE_DAYS = ["2026-10-01", "2026-10-02", "2026-10-03", "2026-10-04", "2026-10-05"];

  it("con limit restituisce i più recenti e il cursore della pagina dopo", async () => {
    await seedDays(FIVE_DAYS);

    const { status, body } = await getExpenses("?limit=2");

    expect(status).toBe(200);
    expect(descriptions(body)).toEqual(["2026-10-05", "2026-10-04"]);
    expect(body.nextCursor).toEqual(expect.any(String));
  });

  it("seguendo i cursori dà ogni movimento una volta sola, in ordine", async () => {
    await seedDays(FIVE_DAYS);

    expect(await allPages("?limit=2")).toEqual([
      ["2026-10-05", "2026-10-04"],
      ["2026-10-03", "2026-10-02"],
      ["2026-10-01"],
    ]);
  });

  it("se l'ultima pagina è piena non rimanda a una pagina vuota", async () => {
    await seedDays(FIVE_DAYS.slice(0, 4));

    expect(await allPages("?limit=2")).toHaveLength(2);
  });

  it("non salta né ripete i movimenti con la stessa data", async () => {
    const { me, myCategory } = await seedTwoUsers();
    for (const description of ["a", "b", "c", "d", "e"]) {
      await createExpense({ userId: me.id, categoryId: myCategory.id, amount: "1.00", date: "2026-10-01", description });
    }

    const pages = await allPages("?limit=2");

    expect(pages.map((page) => page.length)).toEqual([2, 2, 1]);
    expect(pages.flat().sort()).toEqual(["a", "b", "c", "d", "e"]);
  });

  // Contando le righe da saltare, la seconda pagina partirebbe da 2026-10-02 e salterebbe 2026-10-03
  it("un movimento cancellato fra una pagina e l'altra non fa saltare il successivo", async () => {
    await seedDays(FIVE_DAYS);
    const first: { body: ExpensePage } = await getExpenses("?limit=2");

    // Proprio l'ultimo della pagina, da cui riparte il cursore
    await prisma.expense.deleteMany({ where: { date: new Date("2026-10-04") } });
    const second = await getExpenses(`?limit=2&cursor=${first.body.nextCursor}`);

    expect(descriptions(second.body)).toEqual(["2026-10-03", "2026-10-02"]);
  });

  // Contando le righe da saltare, la seconda pagina ripeterebbe 2026-10-04
  it("un movimento aggiunto fra una pagina e l'altra non fa ripetere l'ultimo", async () => {
    const { me, myCategory } = await seedDays(FIVE_DAYS);
    const first: { body: ExpensePage } = await getExpenses("?limit=2");

    await createExpense({ userId: me.id, categoryId: myCategory.id, amount: "1.00", date: "2026-10-06", description: "2026-10-06" });
    const second = await getExpenses(`?limit=2&cursor=${first.body.nextCursor}`);

    expect(descriptions(second.body)).toEqual(["2026-10-03", "2026-10-02"]);
  });

  it("le pagine rispettano i filtri e contengono solo i movimenti dell'utente", async () => {
    const { me, other, myCategory, otherCategory } = await seedTwoUsers();
    for (const date of FIVE_DAYS) {
      await createExpense({ userId: me.id, categoryId: myCategory.id, amount: "1.00", date, type: "income", description: date });
      await createExpense({ userId: me.id, categoryId: myCategory.id, amount: "1.00", date, description: "spesa" });
      await createExpense({ userId: other.id, categoryId: otherCategory.id, amount: "1.00", date, type: "income", description: "non mia" });
    }

    expect(await allPages("?type=income&limit=3")).toEqual([
      ["2026-10-05", "2026-10-04", "2026-10-03"],
      ["2026-10-02", "2026-10-01"],
    ]);
  });
});

describe("GET /api/expenses/totals", () => {
  async function getTotals(query = "") {
    const response = await GET_TOTALS(jsonRequest("GET", `/api/expenses/totals${query}`));
    return { status: response.status, body: await response.json() };
  }

  it("risponde 401 senza sessione", async () => {
    expect((await getTotals()).status).toBe(401);
  });

  it("risponde 400 con filtri non validi", async () => {
    await seedTwoUsers();

    expect(await getTotals("?month=0&year=2026")).toEqual({ status: 400, body: { error: "Mese non valido" } });
  });

  it("somma spese ed entrate del mese dell'utente, senza errori di arrotondamento", async () => {
    const { me, other, myCategory, otherCategory } = await seedTwoUsers();
    await createExpense({ userId: me.id, categoryId: myCategory.id, amount: "0.10", date: "2026-10-01" });
    await createExpense({ userId: me.id, categoryId: myCategory.id, amount: "0.20", date: "2026-10-31" });
    await createExpense({ userId: me.id, categoryId: myCategory.id, amount: "1500.00", date: "2026-10-15", type: "income" });
    await createExpense({ userId: me.id, categoryId: myCategory.id, amount: "99.00", date: "2026-11-01" });
    await createExpense({ userId: other.id, categoryId: otherCategory.id, amount: "50.00", date: "2026-10-10" });

    expect(await getTotals("?month=10&year=2026")).toEqual({ status: 200, body: { expense: 0.3, income: 1500 } });
  });

  it("applica i filtri della lista", async () => {
    const { me, myCategory } = await seedTwoUsers();
    const salary = await createCategory({ name: "Stipendio", userId: me.id });
    await createExpense({ userId: me.id, categoryId: myCategory.id, amount: "30.00", date: "2026-10-02" });
    await createExpense({ userId: me.id, categoryId: salary.id, amount: "1500.00", date: "2026-10-01", type: "income" });

    expect((await getTotals("?type=expense")).body).toEqual({ expense: 30, income: 0 });
    expect((await getTotals(`?categoryId=${salary.id}`)).body).toEqual({ expense: 0, income: 1500 });
  });

  it("senza movimenti i totali sono zero", async () => {
    await seedTwoUsers();

    expect(await getTotals()).toEqual({ status: 200, body: { expense: 0, income: 0 } });
  });
});

describe("POST /api/expenses", () => {
  const body = (categoryId: string) => ({
    amount: 19.99,
    description: "Spesa al mercato",
    categoryId,
    date: "2026-10-08",
  });

  it("risponde 401 senza sessione", async () => {
    const response = await POST(jsonRequest("POST", "/api/expenses", body("qualunque")));

    expect(response.status).toBe(401);
  });

  it("risponde 400 con il messaggio di validazione", async () => {
    const { myCategory } = await seedTwoUsers();

    const response = await POST(jsonRequest("POST", "/api/expenses", { ...body(myCategory.id), amount: -5 }));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "L'importo deve essere positivo" });
  });

  it("crea il movimento per l'utente della sessione e risponde 201", async () => {
    const { me, myCategory } = await seedTwoUsers();

    const response = await POST(jsonRequest("POST", "/api/expenses", body(myCategory.id)));
    const expense: ExpenseResponse = await response.json();
    const saved = await prisma.expense.findUnique({ where: { id: expense.id } });

    expect(response.status).toBe(201);
    expect(expense).toMatchObject({
      amount: 19.99,
      description: "Spesa al mercato",
      type: "expense",
      category: { name: "Spesa" },
    });
    expect(saved?.userId).toBe(me.id);
    expect(saved?.amount.toFixed(2)).toBe("19.99");
  });

  it("salva la descrizione cifrata nel database", async () => {
    const { myCategory } = await seedTwoUsers();

    const response = await POST(jsonRequest("POST", "/api/expenses", body(myCategory.id)));
    const { id }: ExpenseResponse = await response.json();
    const stored = await storedDescription(id);

    expect(stored).not.toContain("mercato");
    expect(decrypt(stored)).toBe("Spesa al mercato");
  });
});

describe("PUT /api/expenses/[id]", () => {
  it("risponde 401 senza sessione", async () => {
    const response = await PUT(jsonRequest("PUT", "/api/expenses/x", { amount: 1 }), routeContext("x"));

    expect(response.status).toBe(401);
  });

  it("risponde 404 su un movimento di un altro utente e non lo modifica", async () => {
    const { other, otherCategory } = await seedTwoUsers();
    const theirs = await createExpense({ userId: other.id, categoryId: otherCategory.id, amount: "50.00", date: "2026-10-01" });

    const response = await PUT(jsonRequest("PUT", `/api/expenses/${theirs.id}`, { amount: 1 }), routeContext(theirs.id));
    const unchanged = await prisma.expense.findUnique({ where: { id: theirs.id } });

    expect(response.status).toBe(404);
    expect(unchanged?.amount.toFixed(2)).toBe("50.00");
  });

  it("risponde 404 su un movimento che non esiste", async () => {
    await seedTwoUsers();

    const response = await PUT(jsonRequest("PUT", "/api/expenses/inesistente", { amount: 1 }), routeContext("inesistente"));

    expect(response.status).toBe(404);
  });

  it("risponde 400 con dati non validi", async () => {
    const { me, myCategory } = await seedTwoUsers();
    const mine = await createExpense({ userId: me.id, categoryId: myCategory.id, amount: "10.00", date: "2026-10-01" });

    const response = await PUT(jsonRequest("PUT", `/api/expenses/${mine.id}`, { amount: 10.999 }), routeContext(mine.id));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "L'importo non può avere più di due decimali" });
  });

  it("aggiorna solo i campi inviati e cifra la nuova descrizione", async () => {
    const { me, myCategory } = await seedTwoUsers();
    const mine = await createExpense({ userId: me.id, categoryId: myCategory.id, amount: "10.00", date: "2026-10-01", description: "Prima" });

    const response = await PUT(jsonRequest("PUT", `/api/expenses/${mine.id}`, { description: "Dopo" }), routeContext(mine.id));
    const updated: ExpenseResponse = await response.json();
    const stored = await storedDescription(mine.id);

    expect(response.status).toBe(200);
    expect(updated).toMatchObject({ description: "Dopo", amount: 10 });
    expect(stored).not.toContain("Dopo");
    expect(decrypt(stored)).toBe("Dopo");
  });
});

describe("DELETE /api/expenses/[id]", () => {
  it("risponde 401 senza sessione", async () => {
    const response = await DELETE(jsonRequest("DELETE", "/api/expenses/x"), routeContext("x"));

    expect(response.status).toBe(401);
  });

  it("risponde 404 su un movimento di un altro utente e non lo cancella", async () => {
    const { other, otherCategory } = await seedTwoUsers();
    const theirs = await createExpense({ userId: other.id, categoryId: otherCategory.id, amount: "50.00", date: "2026-10-01" });

    const response = await DELETE(jsonRequest("DELETE", `/api/expenses/${theirs.id}`), routeContext(theirs.id));

    expect(response.status).toBe(404);
    expect(await prisma.expense.count({ where: { id: theirs.id } })).toBe(1);
  });

  it("cancella il movimento dell'utente", async () => {
    const { me, myCategory } = await seedTwoUsers();
    const mine = await createExpense({ userId: me.id, categoryId: myCategory.id, amount: "10.00", date: "2026-10-01" });

    const response = await DELETE(jsonRequest("DELETE", `/api/expenses/${mine.id}`), routeContext(mine.id));

    expect(response.status).toBe(200);
    expect(await prisma.expense.count({ where: { id: mine.id } })).toBe(0);
  });
});

describe("categoria di un movimento", () => {
  it("accetta una categoria predefinita", async () => {
    await seedTwoUsers();
    const shared = await createCategory({ name: "Casa", isDefault: true });

    const response = await POST(jsonRequest("POST", "/api/expenses", { amount: 10, categoryId: shared.id, date: "2026-10-08" }));

    expect(response.status).toBe(201);
  });

  // Accettare la categoria di un altro utente gli mostrerebbe il suo nome nel movimento
  // e gli impedirebbe di cancellarla. Inesistente o altrui, la risposta è la stessa.
  it("POST non accetta la categoria di un altro utente", async () => {
    const { otherCategory } = await seedTwoUsers();

    const response = await POST(jsonRequest("POST", "/api/expenses", { amount: 10, categoryId: otherCategory.id, date: "2026-10-08" }));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Categoria non valida" });
    expect(await prisma.expense.count()).toBe(0);
  });

  it("POST risponde 400 su una categoria che non esiste", async () => {
    await seedTwoUsers();

    const response = await POST(jsonRequest("POST", "/api/expenses", { amount: 10, categoryId: "inesistente", date: "2026-10-08" }));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Categoria non valida" });
  });

  it("PUT non sposta un movimento nella categoria di un altro utente", async () => {
    const { me, myCategory, otherCategory } = await seedTwoUsers();
    const mine = await createExpense({ userId: me.id, categoryId: myCategory.id, amount: "10.00", date: "2026-10-01" });

    const response = await PUT(jsonRequest("PUT", `/api/expenses/${mine.id}`, { categoryId: otherCategory.id }), routeContext(mine.id));
    const unchanged = await prisma.expense.findUnique({ where: { id: mine.id } });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Categoria non valida" });
    expect(unchanged?.categoryId).toBe(myCategory.id);
  });

  it("PUT sposta un movimento in un'altra categoria dell'utente", async () => {
    const { me, myCategory } = await seedTwoUsers();
    const mine = await createExpense({ userId: me.id, categoryId: myCategory.id, amount: "10.00", date: "2026-10-01" });
    const gym = await createCategory({ name: "Palestra", userId: me.id });

    const response = await PUT(jsonRequest("PUT", `/api/expenses/${mine.id}`, { categoryId: gym.id }), routeContext(mine.id));

    expect(response.status).toBe(200);
    expect((await prisma.expense.findUnique({ where: { id: mine.id } }))?.categoryId).toBe(gym.id);
  });
});
