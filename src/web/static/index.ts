// @ts-ignore -- idk why it errors

import { gtfsFunctionImplementation } from "../../../packages/open-bus-api/build/index.mjs";
import {
  LeafletMap,
  TileLayer,
  Marker,
  Icon as LeafletIcon,
  Canvas,
  CircleMarker,
} from "../../../node_modules/leaflet/src/Leaflet.js";
// } from "leaflet";
import { Stop } from "gtfs";
import { logger } from "../../common/functions/index.js";

function initializeSqlite() {
  const worker = new Worker("./sqliteWorker.js", { type: "module" });
  worker.onmessage = function (e) {
    console.log("data from worker:", e.data);
  };

  const offlineBtn = document.getElementById(
    "offline-btn",
  ) as HTMLButtonElement | null;

  offlineBtn?.addEventListener("click", () => {
    worker.postMessage("offline-fetch");
    offlineBtn.disabled = true;
  });
}

function initializeLeaflet() {
  const canvas = new Canvas({ padding: 0.5 });
  const map = new LeafletMap("map", { renderer: canvas }).setView(
    [31.430795, 34.586064],
    13,
  );

  new TileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> - Maziz!',
    crossOrigin: "anonymous",
  }).addTo(map);

  return { map, canvas };
}

async function showStopsOnMap(map: LeafletMap, canvas: Canvas, stops: Stop[]) {
  // const busLeafletIcon = new LeafletIcon({
  //   iconUrl: "../media/directions-bus.png",
  // });

  stops.forEach((stop) => {
    const marker = new CircleMarker([stop.stopLat, stop.stopLon], {
      renderer: canvas,
      // icon: busLeafletIcon,
    });

    if (stop.stopName) marker.bindTooltip(stop.stopName);
    marker.addTo(map);
  });

  return stops;
}

function locationSearchEventListener(
  inputEl: HTMLInputElement,
  listEl: HTMLUListElement,
  map: LeafletMap,
  stops: Stop[],
  maxOptionNum: number,
) {
  console.log(inputEl.value);
  console.log(stops.length);

  let counter = 0;
  const newElements: HTMLLIElement[] = [];
  inputEl.replaceChildren();
  listEl.replaceChildren();

  for (const stop of stops) {
    if (counter > maxOptionNum) break;
    else if (inputEl.value && stop.stopName?.includes(inputEl.value)) {
      const li = document.createElement("li");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = stop.stopName;
      btn.onclick = () => {
        console.log("panning...");
        map.panTo({ lon: stop.stopLon, lat: stop.stopLat });
      };
      li.appendChild(btn);
      newElements.push(li);
      counter++;
    }
  }
  listEl?.append(...newElements);
}

function setupLocationSearch(
  elementId: string,
  stops: Stop[],
  map: LeafletMap,
  maxOptionNum: number,
) {
  const locationSearchDiv = document.getElementById(elementId);
  if (!locationSearchDiv) return console.warn("setupLocationSearch");
  const locationSearchInput = locationSearchDiv?.getElementsByTagName(
    "input",
  )[0] as HTMLInputElement | undefined;
  const locationSearchList = locationSearchDiv?.getElementsByTagName(
    "ul",
  )[0] as HTMLUListElement | undefined;
  if (!locationSearchInput || !locationSearchList)
    return console.warn("setupLocationSearch");

  locationSearchInput?.addEventListener("input", () =>
    locationSearchEventListener(
      locationSearchInput,
      locationSearchList,
      map,
      stops,
      maxOptionNum,
    ),
  );
  locationSearchInput?.addEventListener("focusin", () =>
    locationSearchEventListener(
      locationSearchInput,
      locationSearchList,
      map,
      stops,
      maxOptionNum,
    ),
  );

  locationSearchInput?.addEventListener("focusout", () => {
    // Plaster for being able to actually click the children before the children are gone
    setTimeout(() => {
      locationSearchList?.replaceChildren();
    }, 100);
  });
}

async function main() {
  initializeSqlite();

  const { map, canvas: mapCanvas } = initializeLeaflet();
  const gtfsStops = await gtfsFunctionImplementation.getStops();

  const northEastLat: number = 31.46747147083975;
  const northEastLon: number = 34.660148620605476;
  const southWestLat: number = 31.394234718031928;
  const southWestLon: number = 34.51200485229493;

  const stops = await showStopsOnMap(
    map,
    mapCanvas,
    gtfsStops,
    // gtfsStops.filter(
    //   (s) =>
    //     s.stopLat >= southWestLat &&
    //     s.stopLat <= northEastLat &&
    //     s.stopLon >= southWestLon &&
    //     s.stopLon <= northEastLon,
    // ),
  );

  setupLocationSearch("location-search", stops, map, 25);
}

await main();
