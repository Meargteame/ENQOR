/** Shown until the operator's Gmail is connected. Everything below it works without: they then press Send in Gmail itself. */
export function ConnectGmail({ ready, returnUrl, problem }: { ready: boolean; returnUrl: string; problem?: string }) {
  const code = "rounded bg-paper px-1 break-all";
  return (
    <div className="panel mb-3.5 grid gap-3 px-5 py-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-[220px] flex-1 text-[14px] text-muted">
          <span className="text-ink" style={{ fontWeight: 500 }}>Connect your Gmail to send with Enter.</span> Until then, each email opens in Gmail and you send it there.
        </p>
        {/* A plain link: this leaves for Google's own page. */}
        {ready ? <a href="/crm/gmail/connect" className="btn-primary btn-sm">Connect Gmail</a> : null}
      </div>
      {problem ? <p role="alert" className="text-[13px] text-negative">{problem}</p> : null}
      {ready ? <p className="text-[13px] text-faint">ENQOR sends what you press Send on, and looks for answers from companies you emailed, only while you have it open. It can&apos;t change or delete your mail. Google&apos;s page will say it can read your email, because it has no smaller permission for finding answers.</p> : (
        <details className="text-[14px] text-muted">
          <summary className="cursor-pointer text-ink" style={{ fontWeight: 500 }}>How to set it up, once</summary>
          <ol className="mt-2 grid list-decimal gap-1.5 pl-5">
            <li>Signed in with your personal Gmail, open <a className="link" href="https://console.cloud.google.com/auth/overview/personal" target="_blank" rel="noopener noreferrer">Google&apos;s Personal mode page</a>. Google may ask you to turn on 2-Step Verification first.</li>
            <li>Pick <b>Web application</b>, and add this as the authorized redirect URI: <code className={code}>{returnUrl}</code></li>
            <li>Press <b>Continue</b> and keep the window open. It shows a client ID and a client secret, once.</li>
            <li>In Vercel, add them to ENQOR as <code className={code}>GMAIL_CLIENT_ID</code> and <code className={code}>GMAIL_CLIENT_SECRET</code>, for Production, then redeploy.</li>
            <li>In the same Google project, open the <a className="link" href="https://console.cloud.google.com/apis/library/gmail.googleapis.com" target="_blank" rel="noopener noreferrer">Gmail API</a> and press <b>Enable</b>.</li>
            <li>Come back here and press <b>Connect Gmail</b>.</li>
          </ol>
        </details>
      )}
    </div>
  );
}
