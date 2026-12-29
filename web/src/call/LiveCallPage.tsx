import { useState } from "react";
import type { AppConfig } from "../../../server/protocol.ts";
import type { Order } from "../../../server/domain/types.ts";
import type { SettingsControl } from "../lib/settings.ts";
import type { Loaded } from "../lib/useLoad.ts";
import { LiveStrip } from "../strip/LiveStrip.tsx";
import { CallControl } from "./CallControl.tsx";
import { LiveTranscript } from "./LiveTranscript.tsx";
import { OrdersPanel } from "./OrdersPanel.tsx";
import { StatePlate } from "./StatePlate.tsx";
import type { Call } from "./useCall.ts";
import { VoicePanel } from "./VoicePanel.tsx";

interface Props {
  config: AppConfig;
  control: SettingsControl;
  call: Call;
  orders: Loaded<Order[]>;
}

const PANES = [
  { id: "talk", label: "Conversation" },
  { id: "voice", label: "Voice" },
  { id: "orders", label: "Orders" },
] as const;

/** Orders, conversation and control panel side by side. On a phone they become three tabs. */
export function LiveCallPage({ config, control, call, orders }: Props) {
  const [pane, setPane] = useState<(typeof PANES)[number]["id"]>("talk");
  return (
    <div className="call-page" data-pane={pane}>
      <h1 className="for-screen-readers">Live call</h1>
      <div className="band">
        <StatePlate call={call.state} />
        <LiveStrip source={call.state.strip} />
        <CallControl call={call.state} config={config} onStart={() => call.start(control.settings)} onEnd={call.end} />
      </div>
      <div className="panes">
        <OrdersPanel orders={orders} />
        <LiveTranscript call={call.state} />
        <VoicePanel config={config} control={control} call={call.state} />
      </div>
      <div className="pane-tabs" role="group" aria-label="Show">
        {PANES.map(({ id, label }) => (
          <button key={id} aria-pressed={pane === id} onClick={() => setPane(id)}>{label}</button>
        ))}
      </div>
    </div>
  );
}
