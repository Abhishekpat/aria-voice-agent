import { useEffect, useRef } from "react";
import type { AppConfig } from "../../server/protocol.ts";
import { Banner } from "./Banner.tsx";
import { LiveCallPage } from "./call/LiveCallPage.tsx";
import { useCall } from "./call/useCall.ts";
import { useElapsed } from "./call/useElapsed.ts";
import { getConfig, getOrders } from "./lib/api.ts";
import { clock } from "./lib/format.ts";
import { goTo, useRoute, type Route } from "./lib/route.ts";
import { useSettings } from "./lib/settings.ts";
import { useLoad } from "./lib/useLoad.ts";
import { HistoryPage } from "./records/HistoryPage.tsx";
import { QualityPage } from "./records/QualityPage.tsx";
import { RecordPage } from "./records/RecordPage.tsx";

/** Nothing works without the server's configuration, so load that first. */
export function App() {
  const config = useLoad(getConfig, "config");
  if (config.data) return <Console config={config.data} />;
  return (
    <div className="shell">
      <header className="top"><span className="wordmark">Aura Skincare</span></header>
      {config.error
        ? <Banner kind="problem" title={config.error} action={<button className="text-button" onClick={config.reload}>Try again</button>} />
        : <p className="page-note" role="status">Connecting to the server.</p>}
    </div>
  );
}

const TITLES: Record<Route["page"], string> = { call: "Live call", history: "Call history", quality: "Quality" };

/** The three pages. The call, the orders and the settings live here so they survive moving between pages. */
function Console({ config }: { config: AppConfig }) {
  const route = useRoute();
  const orders = useLoad(getOrders, "orders");
  const call = useCall({
    onOrders: orders.setData,
    // Take the manager to the record, unless they are already reading something else.
    onEnded: (callId) => { if (route.page === "call") goTo(`/history/${callId}`); },
  });
  const control = useSettings(config, call.updateSettings);
  const { problem, notice, phase, startedAt, callId } = call.state;
  const elapsed = useElapsed(phase === "live" ? startedAt : null);

  // Changing page keeps the keyboard and screen readers in step with the screen.
  const main = useRef<HTMLElement>(null);
  const address = route.page === "call" ? "call" : `${route.page}/${route.callId ?? ""}`;
  const shown = useRef(address);
  useEffect(() => {
    document.title = `${TITLES[route.page]} | Aura Skincare`;
    if (shown.current !== address) main.current?.focus(); // not on the first page, which nobody navigated to
    shown.current = address;
  }, [address]);

  return (
    <div className="shell">
      <header className="top">
        <a className="wordmark" href="#/call">Aura Skincare</a>
        <nav aria-label="Pages">
          {(["call", "history", "quality"] as const).map((page) => (
            <a key={page} href={`#/${page}`} aria-current={route.page === page ? "page" : undefined}>
              {TITLES[page]}
              {page === "call" && phase === "live" && route.page !== "call" && <span className="nav-timer">{clock(elapsed)}</span>}
            </a>
          ))}
        </nav>
        <span className="top-note">Demo store. No real orders.</span>
      </header>

      {problem && (
        <Banner
          kind="problem" title={problem.title} detail={problem.detail} onDismiss={call.dismiss}
          action={callId && phase === "idle" && address !== `history/${callId}` && <a href={`#/history/${callId}`}>Open {callId}</a>}
        />
      )}
      {!problem && notice && <Banner kind="note" title={notice} onDismiss={call.dismiss} />}

      <main ref={main} tabIndex={-1}>
        {route.page === "call" && <LiveCallPage config={config} control={control} call={call} orders={orders} />}
        {route.page === "history" && (route.callId ? <RecordPage key={route.callId} id={route.callId} /> : <HistoryPage />)}
        {route.page === "quality" && <QualityPage selected={route.callId} />}
      </main>
    </div>
  );
}
