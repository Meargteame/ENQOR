import Link from "next/link";
import { SignIn } from "./_components/sign-in";
import { FrameCentred } from "./_components/frames";

export default function LoginPage() {
  // Same check as src/middleware.ts: without the Supabase keys the app is in landing-only mode and
  // sign-in cannot work. Say so, instead of throwing or bouncing people back to the home page.
  const connected = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  return (
    <FrameCentred>
      {connected ? (
        <SignIn />
      ) : (
        <div role="status">
          <h1 className="text-[36px] leading-[1.05] tracking-[-0.03em] text-white sm:text-[44px]" style={{ fontWeight: 500 }}>
            Sign-in opens soon
          </h1>
          <p className="mt-4 text-[17px] leading-[1.55] text-white/65">
            ENQOR accounts aren’t switched on for this site yet. Please check back shortly.
          </p>
          <Link href="/" className="mt-8 inline-block text-[14px] text-white underline decoration-white/30 underline-offset-4 hover:decoration-white">
            Back to the home page
          </Link>
        </div>
      )}
    </FrameCentred>
  );
}
