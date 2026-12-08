import { prisma } from "@/lib/prisma";

/**
 * Limite ai tentativi di accesso: al massimo MAX_FAILED_LOGINS errori per email negli ultimi
 * FAILED_LOGIN_WINDOW_MS. La finestra è mobile: quando l'errore più vecchio esce dalla finestra
 * torna disponibile un tentativo. I conteggi stanno nel database perché su Vercel ogni richiesta
 * può arrivare a un'istanza diversa, e un contatore in memoria si azzererebbe di continuo.
 */
export const MAX_FAILED_LOGINS = 5;
export const FAILED_LOGIN_WINDOW_MS = 15 * 60 * 1000;

function windowStart() {
  return new Date(Date.now() - FAILED_LOGIN_WINDOW_MS);
}

/** Vero se l'email ha già esaurito i tentativi della finestra. */
export async function isLoginBlocked(email: string) {
  const failures = await prisma.loginAttempt.count({
    where: { email, createdAt: { gt: windowStart() } },
  });
  return failures >= MAX_FAILED_LOGINS;
}

/** Registra un errore e cancella quelli usciti dalla finestra, di qualsiasi email. */
export async function recordFailedLogin(email: string) {
  await prisma.$transaction([
    prisma.loginAttempt.deleteMany({ where: { createdAt: { lte: windowStart() } } }),
    // L'ora viene da qui e non dal default del database: la finestra si calcola con lo
    // stesso orologio, e il now() di Postgres dipenderebbe dal fuso della sessione
    prisma.loginAttempt.create({ data: { email, createdAt: new Date() } }),
  ]);
}

/** Dopo un accesso riuscito gli errori precedenti non contano più. */
export async function clearFailedLogins(email: string) {
  await prisma.loginAttempt.deleteMany({ where: { email } });
}
