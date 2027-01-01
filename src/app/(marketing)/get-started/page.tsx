import type { Metadata } from "next";
import { FROM_LINE } from "@/lib/offer";
import { GetStartedCard } from "./card";

export const metadata: Metadata = {
  title: { absolute: "Get started · ENQOR" },
  description: `Tell us where to reach you and we set ENQOR up for your heating and cooling company. ${FROM_LINE}, no setup fee and no contract.`,
};

export default function GetStartedPage() {
  return (
    <section className="gs" aria-labelledby="gs-h">
      <GetStartedCard id="gs-h" title="Welcome to ENQOR." />
    </section>
  );
}
