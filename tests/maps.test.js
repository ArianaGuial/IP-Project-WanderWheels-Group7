"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { CEBU_HUBS, CEBU_OFFICE, getMapsConfig, registerMapsRoutes } = require("../lib/maps");

test("getMapsConfig returns OpenStreetMap and Cebu hub configuration without an API key", () => {
  const config = getMapsConfig();
  assert.equal(config.provider, "leaflet-osm");
  assert.ok(config.tileUrl.includes("tile.openstreetmap.org"));
  assert.equal(config.office.lat, CEBU_OFFICE.lat);
  assert.equal(config.hubs.length, CEBU_HUBS.length);
});

test("maps routes serve config, Photon search, OSRM routing, and offline fallbacks", async (t) => {
  let failUpstream = false;
  const mockFetch = async (url) => {
    if (failUpstream) {
      throw new Error("upstream unreachable");
    }
    if (url.startsWith("https://photon.komoot.io/")) {
      return {
        ok: true,
        async json() {
          return {
            features: [
              {
                geometry: { coordinates: [123.9054, 10.3292] },
                properties: {
                  name: "IT Park Cebu",
                  street: "Salinas Drive",
                  city: "Cebu City",
                },
              },
            ],
          };
        },
      };
    }
    if (url.startsWith("https://router.project-osrm.org/")) {
      return {
        ok: true,
        async json() {
          return {
            routes: [
              {
                distance: 8420.4,
                duration: 1140.2,
                geometry: {
                  coordinates: [
                    [123.9132, 10.3522],
                    [123.9054, 10.3292],
                  ],
                },
              },
            ],
          };
        },
      };
    }
    throw new Error("Unexpected URL: " + url);
  };

  const app = express();
  registerMapsRoutes(app, { fetchImpl: mockFetch });

  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const base = `http://127.0.0.1:${server.address().port}`;

  const configRes = await fetch(`${base}/api/maps/config`);
  assert.equal(configRes.status, 200);
  assert.equal(configRes.headers.get("cache-control"), "no-store");
  const config = await configRes.json();
  assert.equal(config.provider, "leaflet-osm");
  assert.equal(config.hubs[2].label, "Mactan-Cebu International Airport");

  const shortSearchRes = await fetch(`${base}/api/maps/search?q=a`);
  assert.equal(shortSearchRes.status, 400);

  const searchRes = await fetch(`${base}/api/maps/search?q=IT%20Park`);
  assert.equal(searchRes.status, 200);
  const searchData = await searchRes.json();
  assert.equal(searchData.results[0].name, "IT Park Cebu");
  assert.equal(searchData.results[0].lat, 10.3292);
  assert.equal(searchData.results[0].lng, 123.9054);

  const badRouteRes = await fetch(`${base}/api/maps/route?fromLat=999&fromLng=123&toLat=10&toLng=123`);
  assert.equal(badRouteRes.status, 400);

  const routeRes = await fetch(
    `${base}/api/maps/route?fromLat=10.3522&fromLng=123.9132&toLat=10.3292&toLng=123.9054`,
  );
  assert.equal(routeRes.status, 200);
  const routeData = await routeRes.json();
  assert.equal(routeData.distanceMeters, 8420);
  assert.equal(routeData.durationSeconds, 1140);
  assert.equal(routeData.estimated, false);
  assert.deepEqual(routeData.coordinates, [
    [10.3522, 123.9132],
    [10.3292, 123.9054],
  ]);

  failUpstream = true;
  const fallbackSearch = await fetch(`${base}/api/maps/search?q=Mandaue`);
  assert.equal(fallbackSearch.status, 200);
  const fallbackSearchData = await fallbackSearch.json();
  assert.equal(fallbackSearchData.results[0].hubId, "mandaue-city");

  const fallbackRoute = await fetch(
    `${base}/api/maps/route?fromLat=10.3522&fromLng=123.9132&toLat=10.3075&toLng=123.9794`,
  );
  assert.equal(fallbackRoute.status, 200);
  const fallbackRouteData = await fallbackRoute.json();
  assert.equal(fallbackRouteData.estimated, true);
  assert.ok(fallbackRouteData.distanceMeters > 5000);
});
