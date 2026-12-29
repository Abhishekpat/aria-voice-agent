import type { AppConfig } from "../../../server/protocol.ts";
import type { LanguageSetting, ReplyLength, Tone } from "../../../server/domain/types.ts";
import { clock, speedLabel } from "../lib/format.ts";
import {
  describeChange, LANGUAGES, MAX_INSTRUCTIONS, REPLY_LENGTHS, roundSpeed, sameSettings, SPEED, TONES,
  type SettingsControl,
} from "../lib/settings.ts";
import { Choice } from "./Choice.tsx";
import type { CallState } from "./state.ts";
import { VoicePicker } from "./VoicePicker.tsx";

const TYPING_PAUSE_MS = 250;

// The same apology in each tone, so the choice explains itself.
const TONE_EXAMPLES: Record<Tone, string> = {
  Friendly: "Oh no, let me fix that!",
  Formal: "I apologise for the delay.",
  Empathetic: "That must be frustrating.",
};
const LANGUAGE_NAMES: Record<LanguageSetting, string> = {
  Auto: "Auto-detect", English: "English", Hindi: "Hindi", Hinglish: "Hinglish",
};
const LENGTH_NAMES: Record<ReplyLength, string> = { Short: "Short", Detailed: "Detailed" };

interface Props {
  config: AppConfig;
  control: SettingsControl;
  call: CallState;
}

/** The manager's control panel. Everything here can change while a call is running. */
export function VoicePanel({ config, control, call }: Props) {
  const { settings, change } = control;
  const ticks = Math.round((SPEED.max - SPEED.min) / SPEED.step) + 1;

  return (
    <section className="voice" aria-label="Voice control panel">
      <div className="panel-head">
        <h2>Aria's voice</h2>
        <button className="text-button" onClick={() => change(config.defaults)}>Reset to default</button>
      </div>
      <p className="panel-note" role="status">{statusText(call, config)}</p>

      <div className="field">
        <label htmlFor="speed" className="field-name">Speaking speed <output className="speed-value">{speedLabel(settings.speed)}</output></label>
        <input
          id="speed" className="fader" type="range" min={SPEED.min} max={SPEED.max} step={SPEED.step}
          value={settings.speed} aria-valuetext={`${speedLabel(settings.speed)} of normal speed`}
          onChange={(event) => change({ speed: roundSpeed(Number(event.target.value)) }, TYPING_PAUSE_MS)}
        />
        <div className="fader-ticks" aria-hidden="true">
          {Array.from({ length: ticks }, (_, i) => <i key={i} />)}
        </div>
        <div className="fader-scale" aria-hidden="true"><span>0.7 slow</span><span>1.0</span><span>1.3 fast</span></div>
      </div>

      <Choice
        name="tone" label="Tone" options={TONES} value={settings.tone} look="list"
        describe={(tone) => ({ title: tone, detail: TONE_EXAMPLES[tone] })}
        onChange={(tone) => change({ tone })}
      />
      <VoicePicker
        voices={config.voices} value={settings.voice} speed={settings.speed} callRunning={call.phase !== "idle"}
        onChange={(voice) => change({ voice })}
      />
      <Choice
        name="language" label="Language" options={LANGUAGES} value={settings.language} look="cells"
        describe={(language) => ({ title: LANGUAGE_NAMES[language] })}
        onChange={(language) => change({ language })}
      />
      <Choice
        name="reply-length" label="Reply length" options={REPLY_LENGTHS} value={settings.replyLength} look="cells" inline
        describe={(length) => ({ title: LENGTH_NAMES[length] })}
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
  if (call.phase !== "live") return "Saved. You can also change these mid-call.";
  if (call.sent && call.confirmed && !sameSettings(call.sent, call.confirmed)) return "Sending the change.";
  if (!call.applied) return "Changes apply from Aria's next reply.";
  const what = describeChange(call.applied.before, call.applied.settings, config.voices) || "Settings";
  return `${what} applied at ${clock(call.applied.atMs)}.`;
}
