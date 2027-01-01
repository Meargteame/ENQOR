import type { Metadata } from "next";
import Link from "next/link";
import { FROM_LINE } from "@/lib/offer";
import { StartForm } from "../live";
import { Stack } from "./stack";
import "../home.css";
import "./gs.css";

export const metadata: Metadata = {
  title: { absolute: "Get started · ENQOR" },
  description: `Tell us where to reach you and we set ENQOR up for your heating and cooling company. ${FROM_LINE}, no setup fee and no contract.`,
};

export default function GetStartedPage() {
  return (
    <section className="gs" aria-labelledby="gs-h">
      <div className="gs-card">
        <div className="gs-form">
          <div className="gs-pix" aria-hidden />
          <h1 id="gs-h" className="gs-h">Get started with ENQOR</h1>
          <p className="gs-sub">
            {FROM_LINE}, with no setup fee and no contract. Tell us where to reach you, and a person gets you going. We do the setup.
          </p>
          <div className="gs-fields">
            <StartForm />
          </div>
          <p className="gs-foot">
            Already with us? <Link href="/login">Log in</Link>
          </p>
        </div>
        <div className="gs-visual">
          <div className="gs-pix gs-pix-r" aria-hidden />
          <Stack />
        </div>
      </div>
    </section>
  );
}
