import { clerkMiddleware } from '@clerk/nextjs/server';

const authenticate = clerkMiddleware();

export default (async (request, event) => {
  const response = await authenticate(request, event);
  const rewrite = response?.headers.get('x-middleware-rewrite');
  if (process.env.NODE_ENV === 'development' && rewrite === request.url) {
    // Clerk uses a same-URL rewrite to carry its authenticated request headers.
    // Continue routing locally so an HTTPS tunnel cannot turn it into an upstream request.
    response?.headers.delete('x-middleware-rewrite');
    response?.headers.set('x-middleware-next', '1');
  }
  return response;
}) satisfies typeof authenticate;

export const config = {
  matcher: [
    // Skip Next.js internals and all static files, unless found in search params
    '/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
    // Always run for Clerk's auto-proxy path
    '/__clerk/:path*',
    // Always run for API routes
    '/(api|trpc)(.*)',
  ],
};