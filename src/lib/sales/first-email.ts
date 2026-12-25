/**
 * The approved first sales email (2026-12-24). The Templates page and the email writer both use these
 * words, so they can't drift apart. The price comes from src/lib/offer.ts, like the site's.
 */
import { PRICE_LINE } from "@/lib/offer";

export const OFFER_TEXT = [
  `I run ENQOR. When you miss a call from a mobile, it texts the caller within seconds in your company's name, and reminds your team until someone calls back. I set it up with you, you keep your number, and it's ${PRICE_LINE} with no setup fee.`,
  "Roughly how many calls do you miss in a busy week? If it's more than a few, I can show you ENQOR on a 15-minute video call. You can also see how it works here: https://www.enqor.site/#how",
];
export const OPT_OUT = 'This is a sales email. If you\'d rather not hear from me, reply "no thanks" and I won\'t email again.';
