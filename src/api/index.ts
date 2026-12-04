import type { IncomingMessage, ServerResponse } from "node:http";
import { logger } from "../common/functions/logger.js";

export async function getRemoteFile(url: string, isModifiedSince?: string) {
  console.log("tryingZipFiles");
  // const url = "https://gtfs.mot.gov.il/gtfsfiles/ClusterToLine.zip";

  const res = await fetch(url);
  const length = Number(res.headers.get("Content-Length"));
  const lastModified = res.headers.get("last-modified");
  const fileName = url.split("/").at(-1);
  if (!length || !res.body) return;
  if (
    isModifiedSince &&
    lastModified &&
    new Date(isModifiedSince) <= new Date(lastModified)
  )
    return { lastModified };

  const zipFile = new Uint8Array(length);
  let offset = 0;
  for await (const chunk of res.body) {
    zipFile.set(chunk, offset);
    offset += chunk.length;

    process.stdout.clearLine(0);
    process.stdout.cursorTo(0);
    logger(
      `Downloading "${fileName}" --> ${offset} / ${length}, ${((offset / length) * 100).toFixed(0)}%`,
      "debug",
      false,
    );
  }
  process.stdout.write("\n");

  return { zipFile, lastModified };
}

export async function handleApiRequest(
  req: IncomingMessage,
  res: ServerResponse,
) {
  switch (req.url) {
    case "/api/download/israel-public-transportation.zip": {
      const ifModifiedSince = req.headers["if-modified-since"];
      const zipFileResult = await getRemoteFile(
        "https://gtfs.mot.gov.il/gtfsfiles/israel-public-transportation.zip",
        ifModifiedSince,
      );

      if (!zipFileResult?.zipFile && zipFileResult?.lastModified) {
        res.writeHead(304);
        res.end();
        return;
      }

      res.writeHead(200, {
        "Content-Type": "application/zip",
        Date: new Date().toUTCString(),
        "last-modified": `${zipFileResult?.lastModified}`,
        "content-length": zipFileResult?.zipFile?.length,
      });
      res.end(zipFileResult?.zipFile);
      logger("Sent a .zip file", "debug");
      break;
    }
    case "/api/download/israel-and-palestine-latest-free.gpkg.zip": {
      const ifModifiedSince = req.headers["if-modified-since"];
      const zipFileResult = await getRemoteFile(
        "https://download.geofabrik.de/asia/israel-and-palestine/israel-and-palestine-latest-free.gpkg.zip",
        ifModifiedSince,
      );

      if (!zipFileResult?.zipFile && zipFileResult?.lastModified) {
        res.writeHead(304);
        res.end();
        return;
      }

      res.writeHead(200, {
        "Content-Type": "application/zip",
        Date: new Date().toUTCString(),
        "last-modified": `${zipFileResult?.lastModified}`,
        "content-length": zipFileResult?.zipFile?.length,
      });
      res.end(zipFileResult?.zipFile);
      logger("Sent a .zip file", "debug");
      break;
    }
  }
}
