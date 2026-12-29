import type { CSSProperties } from "react";
import type { AppConfig } from "../../../server/protocol.ts";
import type { Tone } from "../../../server/domain/types.ts";
import { clock, speedLabel } from "../lib/format.ts";
import {
  describeChange, LANGUAGES, MAX_INSTRUCTIONS, REPLY_LENGTHS, roundSpeed, sameSettings, SPEED, TONES,
  type SettingsControl,
} from "../lib/settings.ts";
import { Choice } from "./Choice.tsx";
import type { CallState } from "./state.ts";
import { VoicePicker } from "./VoicePicker.tsx";

const TYPING_PAUSE_MS = 250;

// The same news in each tone, so the choice explains itself.
const TONE_EXAMPLES: Record<Tone, string> = {
  Friendly: "Good news, it's already on its way!",
  Formal: "Certainly. Your order is out for delivery.",
  Empathetic: "I know waiting is stressful. It's on its way.",
};

interface Props {
  config: AppConfig;
  control: SettingsControl;
  call: CallState;
}

/** The manager's control panel. Everything here can change while a call is running. */
export function VoicePanel({ config, control, call }: Props) {
  const { settings, change } = control;
  const filled = `${((settings.speed - SPEED.min) / (SPEED.max - SPEED.min)) * 100}%`;

  return (
    <section className="voice" aria-label="Voice control panel">
      <div className="panel-head">
        <h2>How Aria speaks</h2>
        <button className="text-button" onClick={() => change(config.defaults)}>Reset</button>
      </div>
      <p className="panel-note" role="status">{statusText(call, config)}</p>

      <div className="field">
        <label htmlFor="speed" className="field-name">Speaking speed <output className="speed-value">{speedLabel(settings.speed)}</output></label>
        <input
          id="speed" className="fader" style={{ "--filled": filled } as CSSProperties} type="range" min={SPEED.min} max={SPEED.max} step={SPEED.step}
          value={settings.speed} aria-valuetext={`${speedLabel(settings.speed)} of normal speed`}
          onChange={(event) => change({ speed: roundSpeed(Number(event.target.value)) }, TYPING_PAUSE_MS)}
        />
        <div className="fader-scale" aria-hidden="true"><span>0.7 slower</span><span>1.3 faster</span></div>
      </div>

      <div>
        <Choice name="tone" label="Tone" options={TONES} value={settings.tone} onChange={(tone) => change({ tone })} />
        <p className="tone-example" key={settings.tone}>{TONE_EXAMPLES[settings.tone]}</p>
      </div>
      <VoicePicker
        voices={config.voices} value={settings.voice} speed={settings.speed} callRunning={call.phase !== "idle"}
        onChange={(voice) => change({ voice })}
      />
      <Choice
        name="language" label="Language" options={LANGUAGES} value={settings.language}
        onChange={(language) => change({ language })}
      />
      <Choice
        name="reply-length" label="Reply length" options={REPLY_LENGTHS} value={settings.replyLength}
        onChange={(replyLength) => change({ replyLength })}
      />

      <div className="field">
        <label htmlFor="instructions" className="field-name">Custom instructions</label>
        <textarea
          id="instructions" rows={2} maxLength={MAX_INSTRUCTIONS} aria-describedby="instructions-note"
          placeholder="For example: mention the Diwali offer, 15% off."
          value={settings.customInstructions}
          onChange={(event) => change({ customInstructions: event.target.value }, TYPING_PAUSE_MS)}
        />
        <p id="instructions-note" className="field-note">Brand policy always wins over these notes.</p>
      </div>
    </section>
  );
}

/** Tells the manager whether a change has reached Aria yet. */
function statusText(call: CallState, config: AppConfig): string {
  if (call.phase !== "live") return "You can change these mid-call too.";
  if (call.sent && call.confirmed && !sameSettings(call.sent, call.confirmed)) return "Sending the change.";
  if (!call.applied) return "Changes apply from Aria's next reply.";
  const what = describeChange(call.applied.before, call.applied.settings, config.voices) || "Settings";
  return `${what} applied at ${clock(call.applied.atMs)}.`;
}
