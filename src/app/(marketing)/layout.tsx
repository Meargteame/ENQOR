import "./site.css";
import { Motion, SiteFooter, SiteHeader } from "./chrome";

export default function MarketingLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="lp">
      <Motion />
      <a href="#main" className="skip">
        Skip to content
      </a>
      <SiteHeader />
      <main id="main">{children}</main>
      <SiteFooter />
    </div>
  );
}
