import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { FrameCentred } from "../login/_components/frames";
import { SetPassword } from "./set-password";

export const metadata: Metadata = { title: "Choose a password" };

/** Where a "Forgot password?" link lands. The link has already signed the person in. */
export default async function SetPasswordPage() {
  const user = await requireUser();
  return (
    <FrameCentred>
      <SetPassword email={user.email ?? ""} />
    </FrameCentred>
  );
}
