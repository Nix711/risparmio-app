-- Porta in forma canonica le email già salvate: senza spazi ai lati e in minuscolo.
-- Da questa versione login, registrazione e profilo normalizzano l'email prima di
-- cercarla (lib/validations/email.ts): un'email salvata con una maiuscola non
-- verrebbe più trovata e il suo utente non potrebbe accedere.
--
-- È un solo UPDATE, quindi atomico: se due utenti avessero la stessa email scritta
-- in modo diverso, il vincolo di unicità lo farebbe fallire senza cambiare nulla.

UPDATE "User" SET "email" = lower(trim("email")) WHERE "email" <> lower(trim("email"));
