import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { authConfig, LOGIN_BLOCKED_CODE } from "@/lib/auth.config";
import { authorizeCredentials, LoginBlockedError } from "@/lib/credentials";

/** Lanciato da authorize, fa arrivare LOGIN_BLOCKED_CODE come `code` nella risposta di signIn. */
class TooManyLoginAttempts extends CredentialsSignin {
  code = LOGIN_BLOCKED_CODE;
}

export const { handlers, signIn, signOut, auth } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      name: "credentials",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        try {
          return await authorizeCredentials(credentials);
        } catch (error) {
          if (error instanceof LoginBlockedError) {
            throw new TooManyLoginAttempts();
          }
          throw error;
        }
      },
    }),
  ],
});
