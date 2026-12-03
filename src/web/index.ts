import { IncomingMessage, type ServerResponse } from "node:http";
import { join as joinPath } from "path";
import { logger } from "../common/functions/logger.js";
import { readFile } from "node:fs";
import { setError } from "../common/functions/set-error.js";

function getContentType(fileSuffix: string) {
  switch (fileSuffix) {
    case ".js":
    case ".mjs":
      return `text/javascript`;
    case ".wasm":
      return `application/wasm`;
    case ".html":
    case ".css":
      return `text/${fileSuffix.replace(".", "")}`;
    default:
      return "text/plain"; // The browser may even default to this, if an improper mime type has been given (e.g. ico)
  }
}

function processRequestUrl(
  reqUrl: IncomingMessage["url"],
  res: ServerResponse,
) {
  // TODO: prior to release, make sure to normalize and sanitize pathname since that's userinput. We don't want to allow access to files that are not intended to be served!
  // NOTE: new URL() already does this. But just to be sure!
  if (!reqUrl) return;
  const { pathname } = new URL(
    `http://${process.env.HOST ?? "localhost"}${reqUrl}`,
  );
  let filePath: string;
  if (reqUrl.includes("node_modules") || reqUrl.includes("packages")) {
    filePath = joinPath(import.meta.dirname, "../../", pathname);
  } else {
    filePath = joinPath(import.meta.dirname, "/static", pathname);
  }

  if (pathname.at(-1) === "/" || !pathname.split("/").at(-1)?.includes("."))
    filePath = joinPath(filePath, "index.html");

  const fileSuffix = filePath.match(/\.\w+$/)?.[0];
  if (!fileSuffix) {
    setError(res, new Error("No file suffix found")); // Shouldn't happen due to the logic above.
    return;
  }

  return { filePath, fileSuffix };
}

export function provideStaticResource(
  reqUrl: IncomingMessage["url"],
  res: ServerResponse,
) {
  const processedUrl = processRequestUrl(reqUrl, res);
  if (!processedUrl) {
    setError(res, new Error("Error while processing request url"));
    return;
  }
  const { filePath, fileSuffix } = processedUrl;

  readFile(filePath, (err, data) => {
    if (err) {
      setError(res, err);
      return;
    }

    res.writeHead(200, {
      "Content-Type": getContentType(fileSuffix),
      ...(filePath?.includes("index.html") || filePath?.includes("sqlite")
        ? { "Cross-Origin-Opener-Policy": "same-origin" }
        : {}),
      ...(filePath?.includes("index.html") || filePath?.includes("sqlite")
        ? { "Cross-Origin-Embedder-Policy": "require-corp" }
        : {}),
      "x-content-type-options": "no-sniff",
    });

    res.end(data, () => {
      logger(
        `Served ${filePath.replaceAll(import.meta.dirname, "")} successfully`,
        "info",
      );
    });
  });
}
