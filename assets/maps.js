"use strict";

(function initWanderWheelsMaps() {
  const mapContainer = document.getElementById("cebu-map");
  const hubsContainer = document.getElementById("map-hubs");
  const subtitle = document.getElementById("map-subtitle");
  const externalLink = document.getElementById("map-external-link");
  const mapReadout = document.getElementById("map-route-readout");
  const routeEstimate = document.getElementById("route-estimate");
  const form = document.getElementById("contact-form");

  if (!mapContainer || !form) {
    return;
  }

  const pickupInput = form.elements.pickupLocation;
  const dropoffInput = form.elements.dropoffLocation;
  const deliveryInput = form.elements.address;
  const handoverSelect = form.elements.handover;

  let mapConfig = null;
  let map = null;
  let routeLayer = null;
  let destinationMarker = null;
  let routeTimer = null;
  const hubMarkers = new Map();
  const fieldPoints = new Map();

  function osmUrl(lat, lng, zoom = 15) {
    return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=${zoom}/${lat}/${lng}`;
  }

  function updateExternalLink(lat, lng) {
    if (!externalLink || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      return;
    }
    externalLink.href = osmUrl(lat, lng);
  }

  function setRouteText(message) {
    const hasText = Boolean(message);
    if (mapReadout) {
      mapReadout.textContent = message || "";
      mapReadout.hidden = !hasText;
    }
    if (routeEstimate) {
      routeEstimate.textContent = message || "";
      routeEstimate.hidden = !hasText;
    }
  }

  function setFallback(message) {
    mapContainer.textContent = "";
    const paragraph = document.createElement("p");
    paragraph.className = "map-fallback-message";
    paragraph.textContent = message;
    mapContainer.append(paragraph);
  }

  function highlightHubButton(activeId) {
    if (!hubsContainer) {
      return;
    }
    for (const button of hubsContainer.querySelectorAll(".map-hub-btn")) {
      button.classList.toggle("active", button.dataset.hubId === activeId);
    }
  }

  function findHubByText(value) {
    if (!mapConfig || !value) {
      return null;
    }
    const normalized = value.trim().toLowerCase();
    return (
      mapConfig.hubs.find(
        (hub) =>
          hub.label.toLowerCase() === normalized || hub.name.toLowerCase() === normalized,
      ) || null
    );
  }

  function setFieldPoint(input, point) {
    if (!input) {
      return;
    }
    if (point && Number.isFinite(point.lat) && Number.isFinite(point.lng)) {
      fieldPoints.set(input, point);
    } else {
      fieldPoints.delete(input);
    }
  }

  function selectHub(hub) {
    highlightHubButton(hub.id);
    if (pickupInput) {
      pickupInput.value = hub.label;
      setFieldPoint(pickupInput, { lat: hub.lat, lng: hub.lng, label: hub.label });
    }
    updateExternalLink(hub.lat, hub.lng);

    if (map && hubMarkers.has(hub.id)) {
      const marker = hubMarkers.get(hub.id);
      map.setView([hub.lat, hub.lng], 13);
      marker.openPopup();
    }

    scheduleRouteUpdate(0);
  }

  function renderHubButtons(hubs) {
    if (!hubsContainer || !Array.isArray(hubs)) {
      return;
    }
    hubsContainer.textContent = "";
    for (const hub of hubs) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "map-hub-btn";
      button.dataset.hubId = hub.id;
      button.textContent = hub.label;
      button.addEventListener("click", () => selectHub(hub));
      hubsContainer.append(button);
    }
  }

  async function resolvePointForInput(input, fallbackOffice = false) {
    if (!input) {
      return fallbackOffice && mapConfig ? mapConfig.office : null;
    }
    const text = input.value.trim();
    if (!text) {
      return fallbackOffice && mapConfig ? mapConfig.office : null;
    }
    const cached = fieldPoints.get(input);
    if (cached && cached.label === text) {
      return cached;
    }
    const hub = findHubByText(text);
    if (hub) {
      const point = { lat: hub.lat, lng: hub.lng, label: text };
      setFieldPoint(input, point);
      return point;
    }
    if (text.length < 3) {
      return null;
    }
    try {
      const response = await fetch("/api/maps/search?q=" + encodeURIComponent(text));
      if (!response.ok) {
        return null;
      }
      const data = await response.json();
      const first = data?.results?.[0];
      if (!first) {
        return null;
      }
      const point = { lat: first.lat, lng: first.lng, label: text };
      setFieldPoint(input, point);
      return point;
    } catch {
      return null;
    }
  }

  function clearRouteLayer() {
    if (routeLayer && map) {
      map.removeLayer(routeLayer);
      routeLayer = null;
    }
    if (destinationMarker && map) {
      map.removeLayer(destinationMarker);
      destinationMarker = null;
    }
  }

  function formatDuration(seconds) {
    const minutes = Math.max(1, Math.round(seconds / 60));
    if (minutes < 60) {
      return `${minutes} mins`;
    }
    const hours = Math.floor(minutes / 60);
    const rem = minutes % 60;
    return rem ? `${hours} hr ${rem} mins` : `${hours} hr`;
  }

  async function updateRoute() {
    const handover = handoverSelect?.value || "";
    const pickupText = pickupInput?.value.trim() || "";
    const dropoffText = dropoffInput?.value.trim() || "";
    const deliveryText = deliveryInput?.value.trim() || "";

    let label = "";
    let origin = null;
    let destination = null;

    if (handover === "Delivery" && deliveryText.length >= 3) {
      label = "Delivery route";
      origin = await resolvePointForInput(pickupInput, true);
      destination = await resolvePointForInput(deliveryInput, false);
    } else if (
      pickupText.length >= 3 &&
      dropoffText.length >= 3 &&
      pickupText.toLowerCase() !== dropoffText.toLowerCase()
    ) {
      label = "Trip route";
      origin = await resolvePointForInput(pickupInput, false);
      destination = await resolvePointForInput(dropoffInput, false);
    }

    if (!origin || !destination) {
      clearRouteLayer();
      setRouteText("");
      return;
    }

    updateExternalLink(destination.lat, destination.lng);

    try {
      const params = new URLSearchParams({
        fromLat: origin.lat,
        fromLng: origin.lng,
        toLat: destination.lat,
        toLng: destination.lng,
      });
      const response = await fetch("/api/maps/route?" + params.toString());
      if (!response.ok) {
        throw new Error("Route unavailable");
      }
      const route = await response.json();
      const km = (route.distanceMeters / 1000).toFixed(1);
      const timeText = formatDuration(route.durationSeconds);
      const prefix = route.estimated ? `${label} (approx.)` : label;
      setRouteText(`${prefix}: ${km} km (~${timeText})`);

      if (map && window.L && Array.isArray(route.coordinates) && route.coordinates.length >= 2) {
        clearRouteLayer();
        routeLayer = window.L.polyline(route.coordinates, {
          color: "#ff9d0b",
          weight: 5,
          opacity: 0.9,
        }).addTo(map);
        destinationMarker = window.L.circleMarker([destination.lat, destination.lng], {
          radius: 7,
          color: "#1e1e1e",
          fillColor: "#ff9d0b",
          fillOpacity: 1,
          weight: 2,
        }).addTo(map);
        map.fitBounds(routeLayer.getBounds(), { padding: [28, 28] });
      }
    } catch {
      clearRouteLayer();
      setRouteText("");
    }
  }

  function scheduleRouteUpdate(delayMs = 500) {
    clearTimeout(routeTimer);
    routeTimer = setTimeout(updateRoute, delayMs);
  }

  function attachPhotonAutocomplete(input) {
    if (!input || !input.parentNode) {
      return;
    }
    const wrapper = document.createElement("span");
    wrapper.className = "place-field";
    input.parentNode.insertBefore(wrapper, input);
    wrapper.append(input);

    const list = document.createElement("ul");
    list.className = "place-suggestions";
    list.setAttribute("role", "listbox");
    list.hidden = true;
    wrapper.append(list);

    let searchTimer = null;
    let activeController = null;

    function hideList() {
      list.hidden = true;
      list.textContent = "";
    }

    function pickSuggestion(item) {
      input.value = item.label;
      setFieldPoint(input, { lat: item.lat, lng: item.lng, label: item.label });
      hideList();
      updateExternalLink(item.lat, item.lng);
      if (map) {
        map.setView([item.lat, item.lng], 14);
      }
      scheduleRouteUpdate(0);
    }

    async function runSearch(query) {
      if (activeController) {
        activeController.abort();
      }
      activeController = new AbortController();
      try {
        const response = await fetch("/api/maps/search?q=" + encodeURIComponent(query), {
          signal: activeController.signal,
        });
        if (!response.ok) {
          hideList();
          return;
        }
        const data = await response.json();
        const items = Array.isArray(data?.results) ? data.results : [];
        if (!items.length || document.activeElement !== input) {
          hideList();
          return;
        }
        list.textContent = "";
        for (const item of items) {
          const li = document.createElement("li");
          li.setAttribute("role", "option");
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "place-suggestion-btn";
          btn.textContent = item.label;
          btn.addEventListener("mousedown", (event) => {
            event.preventDefault();
            pickSuggestion(item);
          });
          li.append(btn);
          list.append(li);
        }
        list.hidden = false;
      } catch {
        hideList();
      }
    }

    input.addEventListener("input", () => {
      fieldPoints.delete(input);
      const query = input.value.trim();
      clearTimeout(searchTimer);
      if (query.length < 3) {
        hideList();
        return;
      }
      searchTimer = setTimeout(() => runSearch(query), 350);
    });

    input.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        hideList();
      }
    });

    input.addEventListener("blur", () => {
      setTimeout(hideList, 150);
    });
  }

  function initLeafletMap(config) {
    if (!window.L) {
      setFallback("Map library could not be loaded. Use Open in OpenStreetMap above.");
      return;
    }

    mapContainer.textContent = "";
    map = window.L.map(mapContainer).setView([config.office.lat, config.office.lng], 12);
    window.L.tileLayer(config.tileUrl, {
      maxZoom: 19,
      attribution: config.attribution,
    }).addTo(map);

    for (const hub of config.hubs) {
      const marker = window.L.marker([hub.lat, hub.lng]).addTo(map);
      const popup = document.createElement("div");
      const title = document.createElement("strong");
      title.textContent = hub.name;
      const br = document.createElement("br");
      const addr = document.createElement("span");
      addr.textContent = hub.address;
      popup.append(title, br, addr);
      marker.bindPopup(popup);
      marker.on("click", () => selectHub(hub));
      hubMarkers.set(hub.id, marker);
    }

    if (subtitle) {
      subtitle.textContent = "Click a Cebu hub or enter locations to preview your route.";
    }
    highlightHubButton("cebu-city");
  }

  function wireFormListeners() {
    for (const field of [pickupInput, dropoffInput, deliveryInput]) {
      if (field) {
        attachPhotonAutocomplete(field);
        field.addEventListener("input", () => scheduleRouteUpdate(600));
        field.addEventListener("change", () => scheduleRouteUpdate(0));
      }
    }
    if (handoverSelect) {
      handoverSelect.addEventListener("change", () => scheduleRouteUpdate(0));
    }
    form.addEventListener("reset", () => {
      setTimeout(() => {
        fieldPoints.clear();
        clearRouteLayer();
        highlightHubButton("cebu-city");
        setRouteText("");
      }, 0);
    });
  }

  async function bootstrap() {
    wireFormListeners();
    try {
      const response = await fetch("/api/maps/config");
      if (!response.ok) {
        throw new Error("Maps configuration unavailable.");
      }
      mapConfig = await response.json();
      renderHubButtons(mapConfig.hubs);
      updateExternalLink(mapConfig.office.lat, mapConfig.office.lng);
      initLeafletMap(mapConfig);
    } catch {
      setFallback("Map service is temporarily unavailable. Use Open in OpenStreetMap above.");
    }
  }

  bootstrap();
})();
