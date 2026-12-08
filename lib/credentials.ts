import { compare } from "bcryptjs";
import { clearFailedLogins, isLoginBlocked, recordFailedLogin } from "@/lib/loginAttempts";
import { prisma } from "@/lib/prisma";
import { loginSchema } from "@/lib/validations/auth";

/**
 * L'email ha esaurito i tentativi (lib/loginAttempts.ts). lib/auth.ts la traduce nell'errore
 * di NextAuth che porta il codice alla pagina di login: next-auth non si importa qui perché
 * fuori da Next, nei test, non si carica.
 */
export class LoginBlockedError extends Error {
  constructor() {
    super("Troppi tentativi di accesso sbagliati");
    this.name = "LoginBlockedError";
  }
}

/**
 * Verifica email e password del form di login. Restituisce l'utente da mettere nella
 * sessione oppure null, che NextAuth traduce in CredentialsSignin senza dire quale
 * dei due campi era sbagliato. Lancia LoginBlockedError se l'email è bloccata.
 *
 * Sta fuori da lib/auth.ts per poterla testare: i test d'integrazione simulano quel modulo.
 */
export async function authorizeCredentials(credentials: unknown) {
  const validated = loginSchema.safeParse(credentials);

  if (!validated.success) {
    return null;
  }

  const { email, password } = validated.data;

  // Durante il blocco la password non si controlla nemmeno, così non si può continuare a
  // provarne. Vale anche per le email che non esistono: il blocco non rivela quali account ci sono.
  if (await isLoginBlocked(email)) {
    throw new LoginBlockedError();
  }

  const user = await prisma.user.findUnique({
    where: { email },
  });

  if (!user) {
    await recordFailedLogin(email);
    return null;
  }

  const passwordMatch = await compare(password, user.password);

  if (!passwordMatch) {
    await recordFailedLogin(email);
    return null;
  }

  await clearFailedLogins(email);

  return {
    id: user.id,
    email: user.email,
    name: user.name,
  };
}
