import { describe, expect, it } from "vitest";
import { emailAddress } from "./email";

describe("emailAddress", () => {
  it("porta l'email in minuscolo", () => {
    expect(emailAddress().parse("Demo@BalanceBook.Local")).toBe("demo@balancebook.local");
  });

  it("toglie gli spazi ai lati prima di controllare il formato", () => {
    expect(emailAddress().parse("  demo@balancebook.local ")).toBe("demo@balancebook.local");
  });

  it.each([["demo"], [""], ["   "], [undefined], [42]])("rifiuta %j con il messaggio dato", (value) => {
    const result = emailAddress("Email sbagliata").safeParse(value);
    expect(result.error?.issues[0].message).toBe("Email sbagliata");
  });
});
