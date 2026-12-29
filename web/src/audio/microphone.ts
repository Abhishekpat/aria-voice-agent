// Opens the microphone and hands out 16 kHz chunks ready to send.

export interface Microphone {
  /** For the voice strip: it listens to the same signal that is sent. */
  analyser: AnalyserNode;
  close: () => void;
}

interface Handlers {
  onChunk: (pcm: ArrayBuffer) => void;
  /** The device was unplugged, or permission was taken away during the call. */
  onLost: () => void;
}

export async function openMicrophone({ onChunk, onLost }: Handlers): Promise<Microphone> {
  const stream = await navigator.mediaDevices.getUserMedia({
    // Echo cancellation stops Aria's own voice, from the laptop speakers, being heard as the customer.
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
  });
  const context = new AudioContext();
  const close = () => {
    for (const track of stream.getTracks()) track.stop(); // turns off Chrome's red recording dot
    if (context.state !== "closed") void context.close();
  };

  try {
    await context.audioWorklet.addModule("/mic-worklet.js");
    const source = context.createMediaStreamSource(stream);
    const analyser = createSpeechAnalyser(context);
    const worklet = new AudioWorkletNode(context, "mic-processor", { channelCount: 1, channelCountMode: "explicit" });
    worklet.port.onmessage = (event: MessageEvent<ArrayBuffer>) => onChunk(event.data);
    source.connect(analyser);
    source.connect(worklet);
    // The worklet outputs silence. Connecting it only keeps the browser running it.
    worklet.connect(context.destination);
    stream.getAudioTracks()[0]?.addEventListener("ended", onLost);
    await context.resume();
    return { analyser, close };
  } catch (error) {
    close();
    throw error;
  }
}

/** Set up for reading speech: about 43 ms of sound per reading, and no smoothing between readings. */
export function createSpeechAnalyser(context: AudioContext): AnalyserNode {
  const analyser = context.createAnalyser();
  analyser.fftSize = context.sampleRate >= 32_000 ? 2048 : 1024;
  analyser.smoothingTimeConstant = 0;
  return analyser;
}
