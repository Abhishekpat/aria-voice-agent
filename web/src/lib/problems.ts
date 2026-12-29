// Words for everything that can go wrong. Each says what happened, then what to do.
import type { ErrorCode } from "../../../server/protocol.ts";

export interface Problem {
  title: string;
  detail: string;
}

export const NOT_SECURE: Problem = {
  title: "The microphone needs a secure address.",
  detail: "Open this page with https, or on localhost, then start the call again.",
};

export const MIC_UNPLUGGED = (at: string): Problem => ({
  title: `The microphone stopped at ${at}, so the call was ended.`,
  detail: "Plug it back in or choose another one in Chrome, then start a new call.",
});

/** getUserMedia fails with a named error. Each name needs a different fix. */
export function microphoneProblem(error: unknown): Problem {
  const name = error instanceof DOMException ? error.name : "";
  switch (name) {
    case "NotAllowedError":
      return {
        title: "Chrome is blocking the microphone.",
        detail: "Click the icon beside the address bar, choose Allow for the microphone, then press Start call again.",
      };
    case "NotFoundError":
    case "OverconstrainedError":
      return { title: "No microphone was found.", detail: "Connect a microphone or headset, then press Start call again." };
    case "NotReadableError":
      return {
        title: "Another app is using the microphone.",
        detail: "Close the app that is using it, such as Zoom or Teams, then press Start call again.",
      };
    default:
      return { title: "The microphone could not be opened.", detail: "Reload the page, then press Start call again." };
  }
}

export const CONNECT_TIMEOUT: Problem = {
  title: "The call did not connect within 10 seconds.",
  detail: "Check your internet connection, then press Start call again.",
};

export const CONNECT_FAILED: Problem = {
  title: "The call could not reach the server.",
  detail: "Check that the server is running, then press Start call again.",
};

export const END_NOT_CONFIRMED: Problem = {
  title: "The call ended here, but the server did not confirm it.",
  detail: "Its record may take a minute to appear in Call history.",
};

export const droppedAt = (at: string): Problem => ({
  title: `The connection dropped at ${at} and did not come back.`,
  detail: "The conversation is saved and will be in Call history within a minute. Check your internet, then start a new call.",
});

export const CALL_OVER: Problem = {
  title: "The call ended while the connection was down.",
  detail: "Its record is in Call history. Start a new call to go on.",
};

const SERVER_ERRORS: Record<ErrorCode, Problem> = {
  NOT_CONFIGURED: { title: "The server has no API keys, so Aria cannot talk.", detail: "Add the missing keys to the server and restart it." },
  BUSY: { title: "Too many calls are running right now.", detail: "Wait a minute, then press Start call again." },
  CALL_OVER,
  PROVIDER_DOWN: { title: "Aria lost a service she needs, and its backup failed too.", detail: "Wait a minute, then press Start call again." },
  BAD_MESSAGE: { title: "The server did not understand this page.", detail: "Reload the page, then press Start call again." },
  SERVER_ERROR: { title: "Something went wrong on the server.", detail: "Press Start call to try again." },
};

/** Our words first, then the server's own sentence if it adds something. */
export function serverProblem(code: ErrorCode, message: string): Problem {
  const known = SERVER_ERRORS[code] ?? SERVER_ERRORS.SERVER_ERROR;
  const extra = message && message !== known.title ? `${message} ` : "";
  return { title: known.title, detail: `${extra}${known.detail}` };
}
