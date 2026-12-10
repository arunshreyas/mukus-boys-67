import { Suspense } from "react";
import { redirect } from "next/navigation";
import Link from "next/link";
import { SignInButton } from "@clerk/nextjs";
import { AuthError, getCurrentUser } from "@/lib/auth/auth-service";
import { resolveRoleRedirectPath } from "@/lib/auth/role-redirects";

async function PortalGate() {
  let actor = null;
  let authErrorMsg: string | null = null;
  try {
    actor = await getCurrentUser();
  } catch (err) {
    authErrorMsg =
      err instanceof AuthError
        ? err.message
        : "Unable to resolve institutional account identity.";
  }

  if (authErrorMsg) {
    return (
      <div className="min-h-screen bg-[#09090B] text-[#FAFAFA] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-lg border border-[#27272A] bg-[#111113] p-6 space-y-4">
          <h1 className="text-[20px] font-semibold tracking-[-0.3px]">
            Access restricted
          </h1>
          <p className="text-[13px] leading-[19px] text-[#A1A1AA]">{authErrorMsg}</p>
          <Link
            href="/"
            className="inline-flex rounded-md border border-[#27272A] bg-[#18181B] px-4 py-2 text-[13px] font-medium text-[#FAFAFA]"
          >
            Back home
          </Link>
        </div>
      </div>
    );
  }

  if (!actor) {
    return (
      <div className="min-h-screen bg-[#09090B] text-[#FAFAFA] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-lg border border-[#27272A] bg-[#111113] p-6 space-y-4">
          <h1 className="text-[20px] font-semibold tracking-[-0.3px]">
            Authentication required
          </h1>
          <p className="text-[13px] leading-[19px] text-[#A1A1AA]">
            Sign in with your institutional or student Clerk account to continue to your authorised portal.
          </p>
          <div className="flex items-center gap-3 pt-1">
            <SignInButton mode="modal">
              <button
                type="button"
                className="rounded-md bg-[#FAFAFA] px-4 py-2 text-[13px] font-medium text-[#09090B] hover:opacity-90 cursor-pointer"
              >
                Sign in
              </button>
            </SignInButton>
            <Link
              href="/"
              className="rounded-md border border-[#27272A] bg-[#18181B] px-4 py-2 text-[13px] font-medium text-[#FAFAFA] hover:bg-[#1F1F23]"
            >
              Back home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (actor.status !== "ACTIVE") {
    return (
      <div className="min-h-screen bg-[#09090B] text-[#FAFAFA] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-lg border border-[#27272A] bg-[#111113] p-6 space-y-3">
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded bg-[#18181B] border border-[#27272A] font-mono text-[11px] text-[#A1A1AA]">
            STATUS: {actor.status}
          </div>
          <h1 className="text-[20px] font-semibold tracking-[-0.3px]">
            Account awaiting activation
          </h1>
          <p className="text-[13px] leading-[19px] text-[#A1A1AA]">
            {actor.role === "STUDENT"
              ? "Complete your student profile registration to activate examination access."
              : "Your institutional account is currently inactive. Contact your administrator."}
          </p>
          {actor.role === "STUDENT" && actor.status === "PENDING" && (
            <Link
              href="/student"
              className="inline-flex rounded-md bg-[#FAFAFA] px-4 py-2 text-[13px] font-medium text-[#09090B]"
            >
              Complete registration
            </Link>
          )}
        </div>
      </div>
    );
  }

  if (actor.role === "ADMIN") {
    return (
      <div className="min-h-screen bg-[#09090B] text-[#FAFAFA] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-lg border border-[#27272A] bg-[#111113] p-6 space-y-4">
          <div className="font-mono text-[11px] text-[#FCA5A5]">LEGACY_ADMIN_RETIRED · 403</div>
          <h1 className="text-[20px] font-semibold tracking-[-0.3px]">
            Administrator role retired
          </h1>
          <p className="text-[13px] leading-[19px] text-[#A1A1AA]">
            Standalone ADMIN accounts have been consolidated into the five-trustee governance model. Sign in with an authorised TRUSTEE, SETTER, CENTRE_OPERATOR, INVESTIGATOR, or STUDENT account.
          </p>
          <Link
            href="/"
            className="inline-flex rounded-md border border-[#27272A] bg-[#18181B] px-4 py-2 text-[13px] font-medium text-[#FAFAFA]"
          >
            Back home
          </Link>
        </div>
      </div>
    );
  }

  redirect(resolveRoleRedirectPath(actor.role));
}

export default function PortalRedirectPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#09090B] text-[#A1A1AA] flex items-center justify-center font-mono text-[12px]">
          Verifying authorised identity...
        </div>
      }
    >
      <PortalGate />
    </Suspense>
  );
}
