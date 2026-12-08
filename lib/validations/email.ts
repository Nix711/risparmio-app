import { z } from "zod";

/**
 * L'email in forma canonica: senza spazi ai lati e in minuscolo. Il database confronta le
 * stringhe così come sono, quindi senza questa normalizzazione "Mario@x.it" e "mario@x.it"
 * sarebbero due utenti diversi e il login con una maiuscola non troverebbe l'account.
 *
 * Il formato si controlla dopo la normalizzazione: con z.email().trim() gli spazi ai lati
 * farebbero fallire il controllo prima di essere tolti.
 */
export const emailAddress = (message = "Email non valida") =>
  z.string(message).trim().toLowerCase().pipe(z.email(message));
