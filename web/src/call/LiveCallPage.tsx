import { useState } from "react";
import type { AppConfig } from "../../../server/protocol.ts";
import type { Order } from "../../../server/domain/types.ts";
import type { SettingsControl } from "../lib/settings.ts";
import type { Loaded } from "../lib/useLoad.ts";
import { LiveTranscript } from "./LiveTranscript.tsx";
import { OrdersPanel } from "./OrdersPanel.tsx";
import { Stage } from "./Stage.tsx";
import type { Call } from "./useCall.ts";
import { VoicePanel } from "./VoicePanel.tsx";

interface Props {
  config: AppConfig;
  control: SettingsControl;
  call: Call;
  orders: Loaded<Order[]>;
}

const PANES = [
  { id: "talk", label: "Aria" },
  { id: "orders", label: "Orders" },
  { id: "voice", label: "Voice" },
] as const;

/** Orders, Aria and the control panel side by side. On a phone they become three tabs. */
export function LiveCallPage({ config, control, call, orders }: Props) {
  const [pane, setPane] = useState<(typeof PANES)[number]["id"]>("talk");
  const [orderId, setOrderId] = useState("ORD-101");
  // Before the first call the stage has the whole height. Then the transcript rises under it.
  const talking = call.state.phase !== "idle" || call.state.lines.length > 0;
  return (
    <div className="call-page" data-pane={pane} data-idle={call.state.phase === "idle"}>
      <h1 className="for-screen-readers">Live call</h1>
      <OrdersPanel orders={orders} chosen={orderId} onChoose={setOrderId} />
      <div className="center" data-talking={talking}>
        <Stage call={call.state} config={config} orderId={orderId} onStart={() => call.start(control.settings)} onEnd={call.end} />
        {talking && <LiveTranscript call={call.state} />}
      </div>
      <VoicePanel config={config} control={control} call={call.state} />
      <div className="pane-tabs" role="group" aria-label="Show">
        {PANES.map(({ id, label }) => (
          <button key={id} aria-pressed={pane === id} onClick={() => setPane(id)}>{label}</button>
        ))}
      </div>
    </div>
  );
}
