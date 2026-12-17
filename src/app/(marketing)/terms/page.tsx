// NEEDS OWNER REVIEW before launch: this is a plain-English draft, not legal advice. Fill in the
// [BRACKETED] placeholders in ../legal/content.ts (PLACEHOLDERS) and have a lawyer read it.
import { LegalPage, legalMetadata } from "../legal/legal-doc";
import { TERMS } from "../legal/content";

export const metadata = legalMetadata(TERMS);

export default function Page() {
  return <LegalPage doc={TERMS} />;
}
