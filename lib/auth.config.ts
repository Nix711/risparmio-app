import type { NextAuthConfig } from "next-auth";

/**
 * Il `code` che signIn restituisce alla pagina di login quando l'email ha esaurito i tentativi
 * (lib/loginAttempts.ts). Sta qui perché questo modulo si può importare anche nel browser.
 */
export const LOGIN_BLOCKED_CODE = "too_many_attempts";

export const authConfig: NextAuthConfig = {
  session: {
    strategy: "jwt",
  },
  pages: {
    signIn: "/login",
  },
  providers: [], // Providers aggiunti in auth.ts (non nell'edge)
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.id as string;
      }
      return session;
    },
    authorized({ auth, request: { nextUrl } }) {
      const isLoggedIn = !!auth?.user;
      const publicRoutes = ["/login", "/register"];
      const isPublicRoute = publicRoutes.includes(nextUrl.pathname);
      const isAuthRoute = nextUrl.pathname.startsWith("/api/auth");

      if (isAuthRoute) {
        return true;
      }

      if (isPublicRoute) {
        if (isLoggedIn) {
          return Response.redirect(new URL("/", nextUrl));
        }
        return true;
      }

      return isLoggedIn;
    },
  },
};
