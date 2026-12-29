import { useEffect, useRef, useState } from "react";
import { getVoicePreview } from "../lib/api.ts";

interface Preview {
  voiceId: string | null;
  state: "stopped" | "loading" | "playing";
  error: string | null;
  play: (voiceId: string, speed: number) => void;
  stop: () => void;
}

/** Plays one voice sample at a time. Starting a call stops it. */
export function useVoicePreview(callRunning: boolean): Preview {
  const [voiceId, setVoiceId] = useState<string | null>(null);
  const [state, setState] = useState<Preview["state"]>("stopped");
  const [error, setError] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const request = useRef(0); // only the newest click may play

  function stop() {
    request.current++;
    audio.current?.pause();
    audio.current = null;
    setState("stopped");
  }

  async function play(id: string, speed: number) {
    stop();
    const mine = request.current;
    setVoiceId(id);
    setState("loading");
    setError(null);
    try {
      const url = URL.createObjectURL(await getVoicePreview(id, speed));
      if (mine !== request.current) return URL.revokeObjectURL(url);
      const player = new Audio(url);
      audio.current = player;
      player.onended = () => { URL.revokeObjectURL(url); if (mine === request.current) setState("stopped"); };
      await player.play();
      if (mine === request.current) setState("playing");
    } catch (problem) {
      if (mine !== request.current) return;
      setState("stopped");
      setError(`The sample could not play. ${(problem as Error).message}`);
    }
  }

  useEffect(() => { if (callRunning) stop(); }, [callRunning]);
  useEffect(() => () => { audio.current?.pause(); }, []); // leaving the page

  return { voiceId, state, error, play, stop };
}
