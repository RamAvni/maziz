import type { IncomingMessage, ServerResponse } from "node:http";
import { logger } from "../common/functions/logger.js";
import fs from "node:fs/promises";
import path from "node:path";
import { setError } from "../common/functions/set-error.js";

export async function fetchRemoteFile(url: string, isModifiedSince?: string) {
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

  const file = new Uint8Array(length);
  let offset = 0;
  for await (const chunk of res.body) {
    file.set(chunk, offset);
    offset += chunk.length;

    process.stdout.clearLine(0);
    process.stdout.cursorTo(0);
    logger(
      `Downloading "${fileName}" --> ${offset} / ${length}, ${((offset / length) * 100).toFixed(0)}%`,
      "info",
      false,
    );
  }
  process.stdout.write("\n");

  return { file, lastModified };
}

async function handleApiFileDownloadRequest(
  req: IncomingMessage,
  res: ServerResponse,
  relativeFilePath: string,
  fetchUrl: string,
) {
  const filePath = path.join(import.meta.dirname, relativeFilePath);
  const ifModifiedSince = req.headers["if-modified-since"];

  // TODO: implement caching and diff mechanism, instead of serving the same ol' file
  const alreadyExistingFile = await fs.readFile(filePath).catch(() => {});

  if (alreadyExistingFile) {
    // NOTE: cache-control is not passed anymore, so this has no effect (commit 7269d5ad6ef69fefc485f2081bd7a0512ee7b905)
    // Check first if the file exists, before fetching it from the web
    // if (!zipFileResult?.file && zipFileResult?.lastModified) {
    //   res.writeHead(304);
    //   res.end();
    //   return;
    // } else

    const fileStats = await fs.stat(filePath);
    res.writeHead(200, {
      "Content-Type": "application/zip",
      Date: new Date().toUTCString(),
      "last-modified": `${fileStats?.mtime.toUTCString()}`,
      "content-length": fileStats?.size,
    });
    res.end(alreadyExistingFile);
    return;
  }

  const fileObj = await fetchRemoteFile(fetchUrl, ifModifiedSince);
  if (fileObj?.file) {
    await fs.writeFile(filePath, fileObj.file, { flag: "w+" });
    logger(`Wrote to ${filePath} from ${fetchUrl}`, "info");
  } else {
    setError(
      res,
      new Error("Could not obtain israel-and-palestine-latest-free.gpkg.zip"),
    );
    return;
  }

  res.writeHead(200, {
    "Content-Type": "application/zip",
    Date: new Date().toUTCString(),
    "last-modified": `${fileObj?.lastModified}`,
    "content-length": fileObj?.file?.length,
  });
  res.end(fileObj?.file);
  return;
}

export async function handleApiRequest(
  req: IncomingMessage,
  res: ServerResponse,
) {
  switch (req.url) {
    case "/api/download/israel-public-transportation.zip": {
      await handleApiFileDownloadRequest(
        req,
        res,
        "../web/static/download/israel-public-transportation.zip",
        "https://gtfs.mot.gov.il/gtfsfiles/israel-public-transportation.zip",
      );
      break;
    }
    case "/api/download/israel-and-palestine-latest-free.gpkg.zip": {
      await handleApiFileDownloadRequest(
        req,
        res,
        "../web/static/download/israel-and-palestine-latest-free.gpkg.zip",
        "https://download.geofabrik.de/asia/israel-and-palestine/israel-and-palestine-latest-free.gpkg.zip",
      );
      break;
    }
    case "/api/download/israel-and-palestine-latest.osm.pbf": {
      await handleApiFileDownloadRequest(
        req,
        res,
        "../web/static/download/israel-and-palestine-latest.osm.pbf",
        "https://download.geofabrik.de/asia/israel-and-palestine/israel-and-palestine-latest.osm.pbf",
      );
      break;
    }
    default: {
      logger(`Unknown api path requested: ${req.url}`, "warn");
      res.writeHead(404);
      res.end();
    }
  }
}
