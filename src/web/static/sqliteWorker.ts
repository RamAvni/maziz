/**
 * See: https://sqlite.org/wasm/doc/trunk/demo-123.md
 * And: https://www.npmjs.com/package/@sqlite.org/sqlite-wasm
 */
import sqlite3InitModule, {
  type Database,
} from "../../../node_modules/@sqlite.org/sqlite-wasm/dist/index.mjs";
import {
  fetchZipFile,
  readZip64File,
  stringifyByteArray,
  Zippedfile,
} from "./zip.js";

// @ts-ignore -- idk why it errors
import { datasetFileNames } from "../../../packages/gtfs/build/consts/datasetFileNames.mjs";
// @ts-ignore -- idk why it errors
import {
  fileNamesToTableNames,
  sqlCreateTableCommands,
  TableName,
} from "../../../packages/gtfs/build/consts/sqlCommands.mjs";

async function initializeSqliteAndDb() {
  try {
    const sqlite3 = await sqlite3InitModule();
    console.info("Running SQLite3 version", sqlite3.version.libVersion);
    const db =
      "opfs" in sqlite3
        ? new sqlite3.oo1.OpfsDb("/mydb.sqlite3")
        : new sqlite3.oo1.DB("/mydb.sqlite3", "ct");
    console.info(
      "opfs" in sqlite3
        ? `OPFS is available, created persisted database at ${db.filename}`
        : `OPFS is not available, created transient database ${db.filename}`,
    );
    globalThis.db = db;
    return db;
  } catch (err) {
    if (err instanceof Error) {
      console.error("Initialization error:", err.name, err.message);
    }
  }
}

function populateDbFromGtfsData(db: Database, zipFiles: Zippedfile[]) {
  // NOTE: agency_url should be NOT NULL, but mot is.. mot.

  for (const zipFile of zipFiles) {
    const fileName = zipFile.headers.fileName;
    const tableName = fileNamesToTableNames[fileName] as TableName | undefined;
    if (!tableName) throw new Error("couldn't find tableName!");

    console.debug(sqlCreateTableCommands[tableName]);
    db.exec(sqlCreateTableCommands[tableName]);

    if (datasetFileNames[tableName]) {
      const stringified = stringifyByteArray(zipFile.file);
      let firstLine: string;
      if (Array.isArray(stringified))
        firstLine = stringified[0]
          .slice(0, stringified[0].indexOf("\n"))
          .replaceAll("\r", "");
      else
        firstLine = stringified
          .slice(0, stringified.indexOf("\n"))
          .replaceAll("\r", "");

      if (!Array.isArray(stringified)) {
        const sqlInsertionValues = stringified
          .slice(stringified.indexOf("\r\n")) // Remove the first line
          .replace("\r\n", "(")
          .replaceAll("\r\n", "),\n(")
          .replaceAll(
            /(?<=[(,])(\d*[^()\d,\n]+\d*[^()\d,\n]*)+(?=[,)])/g, // THIS CAPTURES 8.00
            (match) => `'${match}'`,
          )
          .replaceAll(/(,(?=,))|(,(?=\)))/g, () => `,null`)

          .slice(0, -4); // Remove the last 2 characters left by the big .replaceAll()

        const sql = `
      INSERT INTO ${tableName}
      (${firstLine})
      VALUES ${sqlInsertionValues});
      `;
        console.debug(sql);
        db.exec(sql);
      }
    }
  }
}

async function main() {
  const db = await initializeSqliteAndDb();
  if (!db) {
    console.warn("No database!");
    return;
  }
  // const motGtfsZipFile = await fetchZipFile(
  //   "http://localhost:8080/api/download/israel-public-transportation.zip",
  //   "mot-gtfs-zip-file",
  // );
  // if (!motGtfsZipFile) {
  //   console.warn("Failed to get the zip file!");
  //   return;
  // }
  // const stringifiedFiles = await readZip64File(
  //   motGtfsZipFile,
  //   function (headers, zipAsString) {
  //     // console.log(headers, zipAsString);
  //   },
  // );

  console.log("fetching geofabrik");
  const geofabrikIsraelZipFile = await fetchZipFile(
    "http://localhost:8080/api/download/israel-and-palestine-latest-free.gpkg.zip",
    "geofabrik-israel-gpkg-file",
  );
  if (!geofabrikIsraelZipFile) {
    console.warn("Failed to get the zip file!");
    return;
  }

  const geofabrikFiles = await readZip64File(
    geofabrikIsraelZipFile,
    function (headers, zip) {
      // console.log(headers, zip);
    },
  );
  const stringifiedGeofabrikREADME = stringifyByteArray(geofabrikFiles[0].file);
  console.log(geofabrikFiles);

  // populateDbFromGtfsData(db, zipFiles);

  // const files = stringifiedFiles.reduce(
  //   (prevObj, currentFile) => ({
  //     ...prevObj,
  //     [currentFile.headers.fileName]: normalizeCsvTextFile(
  //       currentFile.stringified,
  //     ),
  //   }),
  //   {},
  // );
  // console.log(files);

  // postMessage(hi);
}

// document.getElementById("offline-btn")?.addEventListener("click", main);
addEventListener("message", (event) => {
  console.log("sqlite worker got a message!");
  if (event.data === "offline-fetch") main();
});
console.log("sqliteworker!");
