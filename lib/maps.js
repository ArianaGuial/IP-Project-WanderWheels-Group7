"use strict";

const CEBU_OFFICE = Object.freeze({
  name: "Wander Wheels — Cebu Hub",
  address: "789 USC Talamban Campus, Talamban, Cebu City, Cebu 6000, Philippines",
  lat: 10.3522,
  lng: 123.9132,
});

const CEBU_HUBS = Object.freeze([
  {
    id: "cebu-city",
    label: "Cebu City",
    name: "Wander Wheels Cebu Hub (USC Talamban)",
    address: "789 USC Talamban Campus, Talamban, Cebu City",
    lat: 10.3522,
    lng: 123.9132,
  },
  {
    id: "mandaue-city",
    label: "Mandaue City",
    name: "Mandaue City Pickup Point",
    address: "Mandaue City, Cebu",
    lat: 10.3236,
    lng: 123.9223,
  },
  {
    id: "mactan-airport",
    label: "Mactan-Cebu International Airport",
    name: "Mactan-Cebu International Airport (MCIA)",
    address: "Mactan-Cebu International Airport, Lapu-Lapu City, Cebu",
    lat: 10.3075,
    lng: 123.9794,
  },
]);

const TILE_URL = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";
const TILE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const PHOTON_ENDPOINT = "https://photon.komoot.io/api/";
const OSRM_ENDPOINT = "https://router.project-osrm.org/route/v1/driving";
const USER_AGENT = "WanderWheels-Cebu/1.0 (https://github.com/ArianaGuial/IP-Project-WanderWheels-Group7)";

/**
 * Returns public OpenStreetMap + Leaflet configuration (no API key required).
 */
function getMapsConfig() {
  return {
    provider: "leaflet-osm",
    tileUrl: TILE_URL,
    attribution: TILE_ATTRIBUTION,
    office: CEBU_OFFICE,
    hubs: CEBU_HUBS,
  };
}

function parseCoordinate(value, min, max) {
  const num = Number(value);
  return Number.isFinite(num) && num >= min && num <= max ? num : null;
}

function haversineMeters(fromLat, fromLng, toLat, toLng) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const earthRadius = 6371000;
  const dLat = toRad(toLat - fromLat);
  const dLng = toRad(toLng - fromLng);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(fromLat)) * Math.cos(toRad(toLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * earthRadius * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatPhotonFeature(feature) {
  const props = feature?.properties || {};
  const coords = feature?.geometry?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) {
    return null;
  }
  const parts = [props.name, props.street, props.district, props.city || props.county, props.state]
    .filter((part, index, list) => part && list.indexOf(part) === index);
  const label = parts.join(", ") || "Cebu Location";
  return {
    label,
    name: props.name || label,
    city: props.city || props.county || "",
    lat: coords[1],
    lng: coords[0],
  };
}

function findMatchingHubs(query) {
  const normalized = query.toLowerCase();
  return CEBU_HUBS.filter(
    (hub) =>
      hub.label.toLowerCase().includes(normalized) ||
      hub.name.toLowerCase().includes(normalized) ||
      hub.address.toLowerCase().includes(normalized),
  ).map((hub) => ({
    label: `${hub.name} — ${hub.address}`,
    name: hub.label,
    city: "Cebu",
    lat: hub.lat,
    lng: hub.lng,
    hubId: hub.id,
  }));
}

/**
 * Registers OpenStreetMap, Photon geocoding, and OSRM routing endpoints.
 */
function registerMapsRoutes(app, options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const searchCache = new Map();

  app.get("/api/maps/config", (req, res) => {
    res.set("Cache-Control", "no-store");
    res.json(getMapsConfig());
  });

  app.get("/api/maps/search", async (req, res) => {
    res.set("Cache-Control", "no-store");
    const query = typeof req.query.q === "string" ? req.query.q.trim() : "";
    if (query.length < 2 || query.length > 150) {
      return res.status(400).json({ message: "Enter 2 to 150 characters to search." });
    }

    const cacheKey = query.toLowerCase();
    const cached = searchCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return res.json({ results: cached.results });
    }

    const hubMatches = findMatchingHubs(query);
    try {
      const url = new URL(PHOTON_ENDPOINT);
      url.searchParams.set("q", /cebu|philippines/i.test(query) ? query : `${query}, Cebu`);
      url.searchParams.set("lat", String(CEBU_OFFICE.lat));
      url.searchParams.set("lon", String(CEBU_OFFICE.lng));
      url.searchParams.set("limit", "5");

      const response = await fetchImpl(url.toString(), {
        headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) {
        throw new Error(`Photon responded with ${response.status}`);
      }
      const data = await response.json();
      const photonResults = Array.isArray(data?.features)
        ? data.features.map(formatPhotonFeature).filter(Boolean)
        : [];

      const seen = new Set(hubMatches.map((item) => `${item.lat.toFixed(4)},${item.lng.toFixed(4)}`));
      const merged = [...hubMatches];
      for (const item of photonResults) {
        const key = `${item.lat.toFixed(4)},${item.lng.toFixed(4)}`;
        if (!seen.has(key)) {
          seen.add(key);
          merged.push(item);
        }
      }

      const results = merged.slice(0, 6);
      if (searchCache.size > 200) {
        searchCache.clear();
      }
      searchCache.set(cacheKey, { results, expiresAt: Date.now() + 5 * 60 * 1000 });
      res.json({ results });
    } catch {
      res.json({ results: hubMatches });
    }
  });

  app.get("/api/maps/route", async (req, res) => {
    res.set("Cache-Control", "no-store");
    const fromLat = parseCoordinate(req.query.fromLat, -90, 90);
    const fromLng = parseCoordinate(req.query.fromLng, -180, 180);
    const toLat = parseCoordinate(req.query.toLat, -90, 90);
    const toLng = parseCoordinate(req.query.toLng, -180, 180);

    if (fromLat === null || fromLng === null || toLat === null || toLng === null) {
      return res.status(400).json({ message: "Valid origin and destination coordinates are required." });
    }

    try {
      const url = `${OSRM_ENDPOINT}/${fromLng},${fromLat};${toLng},${toLat}?overview=full&geometries=geojson`;
      const response = await fetchImpl(url, {
        headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) {
        throw new Error(`OSRM responded with ${response.status}`);
      }
      const data = await response.json();
      const route = data?.routes?.[0];
      if (!route || !Array.isArray(route.geometry?.coordinates)) {
        throw new Error("No driving route returned.");
      }

      const coordinates = route.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
      res.json({
        distanceMeters: Math.round(route.distance),
        durationSeconds: Math.round(route.duration),
        coordinates,
        estimated: false,
      });
    } catch {
      const straightMeters = haversineMeters(fromLat, fromLng, toLat, toLng);
      res.json({
        distanceMeters: Math.round(straightMeters),
        durationSeconds: Math.round((straightMeters / 1000 / 30) * 3600),
        coordinates: [
          [fromLat, fromLng],
          [toLat, toLng],
        ],
        estimated: true,
      });
    }
  });
}

module.exports = { CEBU_OFFICE, CEBU_HUBS, getMapsConfig, registerMapsRoutes };
