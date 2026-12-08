import { describe, expect, it } from "vitest";
import { authorizeCredentials, LoginBlockedError } from "@/lib/credentials";
import { FAILED_LOGIN_WINDOW_MS, MAX_FAILED_LOGINS } from "@/lib/loginAttempts";
import { prisma } from "@/lib/prisma";
import { createUser } from "../helpers/factories";

/** Registra `count` errori per l'email, `msAgo` millisecondi fa. */
function failedLogins(email: string, count: number, msAgo = 0) {
  const createdAt = new Date(Date.now() - msAgo);
  return prisma.loginAttempt.createMany({ data: Array.from({ length: count }, () => ({ email, createdAt })) });
}

const OUTSIDE_WINDOW = FAILED_LOGIN_WINDOW_MS + 60_000;

describe("authorizeCredentials", () => {
  it("con email e password giuste restituisce id, email e nome, mai l'hash della password", async () => {
    const user = await createUser({ password: "demo1234" });

    expect(await authorizeCredentials({ email: user.email, password: "demo1234" })).toEqual({
      id: user.id,
      email: user.email,
      name: user.name,
    });
  });

  it("rifiuta una password sbagliata", async () => {
    const user = await createUser({ password: "demo1234" });

    expect(await authorizeCredentials({ email: user.email, password: "sbagliata" })).toBeNull();
  });

  it("rifiuta un'email che non esiste", async () => {
    expect(await authorizeCredentials({ email: "nessuno@balancebook.test", password: "demo1234" })).toBeNull();
  });

  it.each([
    ["senza email", { password: "demo1234" }],
    ["con un'email non valida", { email: "demo", password: "demo1234" }],
    ["senza password", { email: "utente@balancebook.test", password: "" }],
    ["senza credenziali", undefined],
  ])("rifiuta una richiesta %s", async (_, credentials) => {
    expect(await authorizeCredentials(credentials)).toBeNull();
  });

  it("accetta l'email scritta con le maiuscole", async () => {
    const user = await createUser({ password: "demo1234" });

    expect(await authorizeCredentials({ email: user.email.toUpperCase(), password: "demo1234" })).not.toBeNull();
  });
});

describe("limite ai tentativi di accesso", () => {
  it(`dopo ${MAX_FAILED_LOGINS} password sbagliate blocca anche quella giusta`, async () => {
    const user = await createUser({ password: "demo1234" });

    for (let i = 0; i < MAX_FAILED_LOGINS; i++) {
      expect(await authorizeCredentials({ email: user.email, password: "sbagliata" })).toBeNull();
    }

    await expect(authorizeCredentials({ email: user.email, password: "demo1234" })).rejects.toBeInstanceOf(
      LoginBlockedError
    );
  });

  it("durante il blocco non registra altri tentativi", async () => {
    const user = await createUser({ password: "demo1234" });
    await failedLogins(user.email, MAX_FAILED_LOGINS);

    await expect(authorizeCredentials({ email: user.email, password: "sbagliata" })).rejects.toBeInstanceOf(
      LoginBlockedError
    );

    expect(await prisma.loginAttempt.count({ where: { email: user.email } })).toBe(MAX_FAILED_LOGINS);
  });

  it("blocca anche un'email che non esiste, così il blocco non rivela quali account ci sono", async () => {
    const email = "nessuno@balancebook.test";
    await failedLogins(email, MAX_FAILED_LOGINS);

    await expect(authorizeCredentials({ email, password: "demo1234" })).rejects.toBeInstanceOf(LoginBlockedError);
  });

  it("conta i tentativi senza distinguere maiuscole e minuscole", async () => {
    const user = await createUser({ password: "demo1234" });

    for (let i = 0; i < MAX_FAILED_LOGINS; i++) {
      await authorizeCredentials({ email: user.email.toUpperCase(), password: "sbagliata" });
    }

    await expect(authorizeCredentials({ email: user.email, password: "demo1234" })).rejects.toBeInstanceOf(
      LoginBlockedError
    );
  });

  it("non conta gli errori usciti dalla finestra", async () => {
    const user = await createUser({ password: "demo1234" });
    await failedLogins(user.email, MAX_FAILED_LOGINS, OUTSIDE_WINDOW);

    expect(await authorizeCredentials({ email: user.email, password: "demo1234" })).not.toBeNull();
  });

  it("a ogni errore cancella quelli usciti dalla finestra, di qualsiasi email", async () => {
    const user = await createUser({ password: "demo1234" });
    await failedLogins("altro@balancebook.test", 3, OUTSIDE_WINDOW);

    await authorizeCredentials({ email: user.email, password: "sbagliata" });

    expect(await prisma.loginAttempt.findMany({ select: { email: true } })).toEqual([{ email: user.email }]);
  });

  it("un accesso riuscito azzera gli errori dell'email", async () => {
    const user = await createUser({ password: "demo1234" });
    await failedLogins(user.email, MAX_FAILED_LOGINS - 1);

    expect(await authorizeCredentials({ email: user.email, password: "demo1234" })).not.toBeNull();

    expect(await prisma.loginAttempt.count({ where: { email: user.email } })).toBe(0);
  });

  it("il blocco di un'email non tocca le altre", async () => {
    const user = await createUser({ password: "demo1234" });
    await failedLogins("altro@balancebook.test", MAX_FAILED_LOGINS);

    expect(await authorizeCredentials({ email: user.email, password: "demo1234" })).not.toBeNull();
  });
});
