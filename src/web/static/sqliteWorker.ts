/**
 * See: https://sqlite.org/wasm/doc/trunk/demo-123.md
 * And: https://www.npmjs.com/package/@sqlite.org/sqlite-wasm
 */
import sqlite3InitModule, {
  type Database,
} from "../../../node_modules/@sqlite.org/sqlite-wasm/dist/index.mjs";
import {
  fetchFile,
  readZip64File,
  stringifyByteArray,
  Zippedfile,
} from "./zip.js";
import { parseOSMPbf } from "./osm-pbf.js";

// @ts-ignore -- idk why it errors
import { datasetFileNames } from "../../../packages/gtfs/build/consts/datasetFileNames.mjs";
// @ts-ignore -- idk why it errors
import {
  fileNamesToTableNames,
  sqlCreateTableCommands,
  TableName,
} from "../../../packages/gtfs/build/consts/sqlCommands.mjs";
import { Sqlite3Static } from "@sqlite.org/sqlite-wasm";
import { OpfsDatabase } from "@sqlite.org/sqlite-wasm";

async function initializeSqlite() {
  try {
    const sqlite3 = await sqlite3InitModule();
    console.info("Running SQLite3 version", sqlite3.version.libVersion);

    /** See type definition of OpfsDatabase */
    if (sqlite3.capi.sqlite3_vfs_find("opfs"))
      console.info("OPFS is avaliable!");
    else throw new Error("OPFS is NOT avaliable!");

    globalThis.sqlite3 = sqlite3;
    return sqlite3;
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

function initializeGTFSDb(sqlite3: Sqlite3Static) {
  // TODO
  const gtfsDb = new sqlite3.oo1.OpfsDb("gtfs.sqlite3", "tc");
  globalThis.gtfsDb = gtfsDb;
}

async function initializeGeofabrikDb(sqlite3: Sqlite3Static) {
  const geofabrikIsraelZipFile = await fetchFile(
    "http://localhost:8080/api/download/israel-and-palestine-latest-free.gpkg.zip",
    "geofabrik-israel-gpkg-file",
  );
  if (!geofabrikIsraelZipFile) {
    console.warn("Failed to get the zip file!");
    return;
  }

  const geofabrikFiles = await readZip64File(geofabrikIsraelZipFile);
  const geofabrikGpkg = geofabrikFiles.find(
    (f) => f.headers.fileName === "israel-and-palestine.gpkg",
  );
  if (!geofabrikGpkg) return console.warn("Couldn't find geofabrikGpkg");

  // TODO: note that giving sqlite3 the bytes in order to open the DB, practically makes sqlite3 write the bytes into disk (i think). So we got duplicate data.
  // It means this is not the most optimized thing to do, but we want it to work first.
  await sqlite3.oo1.OpfsDb.importDb(
    "israel-and-palestine.sqlite3",
    geofabrikGpkg.file,
  );
  const geofabrikDb = new sqlite3.oo1.OpfsDb("/israel-and-palestine.sqlite3");
  globalThis.geofabrikDb = geofabrikDb;
  console.log(
    geofabrikDb.selectValues(
      "SELECT name from sqlite_schema WHERE type = 'table'",
    ),
  );

  return geofabrikDb;
}

export type IncomingMessage =
  | {
      task?: "offline-fetch";
    }
  | {
      task?: "geofabrik-search";
      bytesBuffer: ArrayBuffer;
      searchFor: string;
    };
interface gis_osm_pois_free {
  code: number;
  fclass: string; // TODO: more specific;
  fid: number;
  geom: Uint8Array;
  name: string;
  osm_id: string;
}
function setupMessageHandeling(db: OpfsDatabase | void) {
  addEventListener("message", (event) => {
    console.log("sqlite worker got a message!");
    const message: IncomingMessage = event.data;
    if (!message.task) return console.error("message gotten without task");
    switch (message.task) {
      case "offline-fetch": {
        // TODO: implement offline functionality on user request? or always?
        // main();
        break;
      }
      case "geofabrik-search": {
        if (!message.searchFor || !message.bytesBuffer)
          return console.error("missing arguments for geofabrik-search");
        else if (!db) return console.error("no geofabrik db");

        const searchResult = db.exec(
          `SELECT * FROM gis_osm_pois_free WHERE name LIKE '%${message.searchFor}%'`,
          { rowMode: "object" },
        ) as unknown as gis_osm_pois_free[];
        console.log(searchResult);

        const arrayBuffer = new Uint8Array(message.bytesBuffer);

        let offset = 0;
        const encoder = new TextEncoder();
        for (const result of searchResult) {
          if (!result.name) continue;
          const encodedResultName = encoder.encode(result.name);
          arrayBuffer.set(encodedResultName, offset);
          offset += encodedResultName.length;
        }

        break;
      }
    }
  });
}

async function main() {
  const sqlite3 = await initializeSqlite();
  if (!sqlite3) return console.warn("Missing sqlite!");

  initializeGTFSDb(sqlite3);
  // const geofabrikDb = await initializeGeofabrikDb(sqlite3);

  // setupMessageHandeling(geofabrikDb);

  const res = await fetchFile(
    "http://localhost:8080/api/download/israel-and-palestine-latest.osm.pbf",
    "israel-gpkg",
    false,
  );

  if (!res) return console.log("ahh...");
  parseOSMPbf(res);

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
console.log("sqliteworker!");
main();
