import type { VoiceOption } from "../../../server/protocol.ts";
import { useVoicePreview } from "./useVoicePreview.ts";

interface Props {
  voices: VoiceOption[];
  value: string;
  speed: number;
  callRunning: boolean;
  onChange: (voiceId: string) => void;
}

/** Choose Aria's voice, and hear each one at the chosen speed. Not during a call: the microphone would hear it. */
export function VoicePicker({ voices, value, speed, callRunning, onChange }: Props) {
  const preview = useVoicePreview(callRunning);

  return (
    <fieldset className="field">
      <legend className="field-name">Voice {callRunning && <span className="field-aside">Samples are off during a call</span>}</legend>
      <div className="choice choice-list">
        {voices.map((voice) => {
          const state = preview.voiceId === voice.id ? preview.state : "stopped";
          return (
            <div key={voice.id} className="voice-row">
              <label className="option">
                <input type="radio" name="voice" checked={voice.id === value} onChange={() => onChange(voice.id)} />
                <b>{voice.name}</b>
                <span>{voice.description}</span>
              </label>
              <button
                className="text-button" disabled={callRunning}
                aria-label={`${state === "playing" ? "Stop" : "Play"} a sample of ${voice.name}`}
                onClick={() => (state === "stopped" ? preview.play(voice.id, speed) : preview.stop())}
              >
                {state === "playing" ? "Stop" : state === "loading" ? "Loading" : "Play"}
              </button>
            </div>
          );
        })}
      </div>
      {preview.error && <p className="field-error" role="alert">{preview.error}</p>}
    </fieldset>
  );
}
