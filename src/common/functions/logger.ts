type LogLevel = "info" | "debug" | "warn" | "error";
type EscapeCodeName =
  | "black"
  | "red"
  | "green"
  | "yellow"
  | "blue"
  | "purple"
  | "cyan"
  | "white"
  | "reset"
  | "italic";

function getAnsiColor(colorName: EscapeCodeName) {
  switch (colorName) {
    case "black":
      return "\x1b[0;30m";
    case "red":
      return "\x1b[0;31m";
    case "green":
      return "\x1b[0;32m";
    case "yellow":
      return "\x1b[0;33m";
    case "blue":
      return "\x1b[0;34m";
    case "purple":
      return "\x1b[0;35m";
    case "cyan":
      return "\x1b[0;36m";
    case "white":
      return "\x1b[0;37m";
    case "reset":
      return "\x1b[0m";
    case "italic":
      return "\x1b[3m";
  }
}

export function logger(msg: string, logLevel: LogLevel, newLine = true) {
  const prefix = `[${logLevel.toUpperCase()}]:`;
  switch (logLevel) {
    case "info":
      process.stdout.write(
        getAnsiColor("blue") + `${prefix} ${msg}` + getAnsiColor("reset"),
      );
      break;
    case "debug":
      process.stdout.write(
        getAnsiColor("purple") + `${prefix} ${msg}` + getAnsiColor("reset"),
      );
      break;
    case "warn":
      process.stdout.write(
        getAnsiColor("yellow") + `${prefix} ${msg}` + getAnsiColor("reset"),
      );
      break;
    case "error":
      process.stdout.write(
        getAnsiColor("red") + `${prefix} ${msg}` + getAnsiColor("reset"),
      );
      console.trace(getAnsiColor("italic") + "Call Stack:");
      break;
  }
  if (newLine) process.stdout.write("\n");
}
