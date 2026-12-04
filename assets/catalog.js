"use strict";

const grid = document.querySelector(".vehicles");
const examples = [...grid.querySelectorAll(".vehicle-card")];
const dialog = document.querySelector("#myModal");
const modalPhoto = document.querySelector("#modalPhoto");
const book = document.querySelector("#bookButton");
const currency = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
  maximumFractionDigits: 0,
});

function renderSpecs(list, car, includeYear = false) {
  const specs = [
    ["Seats incl. driver", car.seats],
    ["Fuel tank", car.fuel_tank_litres == null ? null : Number(car.fuel_tank_litres) + " L"],
    ["Fuel type", car.fuel_type],
    ["Transmission", car.transmission],
    ["Model year", includeYear ? car.model_year : null],
  ];
  const entries = specs.filter(([, value]) => value != null && value !== "");
  list.hidden = !entries.length;
  for (const [label, value] of entries) {
    const spec = document.createElement("div");
    const term = document.createElement("dt");
    term.textContent = label;
    const definition = document.createElement("dd");
    definition.textContent = value;
    spec.append(term, definition);
    list.append(spec);
  }
}

const fleetById = new Map();
const modalSpecs = dialog.querySelector("#modalSpecs");

grid.addEventListener("click", (event) => {
  const button = event.target.closest(".vehicle-details-button");
  if (!button) {
    return;
  }

  const card = button.closest(".vehicle-card");
  const title = card.querySelector("h3").textContent.trim();
  dialog.querySelector("#modalTitle").textContent = title;
  dialog.querySelector("#modalType").textContent = card.querySelector(".vehicle-type").textContent;
  dialog.querySelector("#modalPrice").textContent = card.querySelector(".price").textContent;
  dialog.querySelector("#modalDescription").textContent = card.querySelector(".description").textContent.trim();
  modalPhoto.replaceChildren(card.querySelector(".vehicle-photo").firstElementChild.cloneNode(true));
  modalSpecs.replaceChildren();
  renderSpecs(modalSpecs, fleetById.get(card.dataset.vehicle) || {}, true);
  book.href = "/dashboard?" + new URLSearchParams({ book: card.dataset.vehicle || title });
  dialog.showModal();
});

dialog.addEventListener("click", (event) => {
  if (event.target === dialog) {
    dialog.close();
  }
});

async function loadVehicleCatalog() {
  const original = new Map(examples.map((card) => [card.querySelector("h3").textContent.trim(), card]));

  try {
    const response = await fetch("/api/rentals/fleet");
    if (!response.ok) {
      throw new Error("Live availability is temporarily unavailable.");
    }

    const fleet = await response.json();
    if (!fleet.length) {
      const empty = document.createElement("p");
      empty.className = "catalog-message";
      empty.textContent = "No vehicles are available. Contact us for help planning your rental.";
      grid.replaceChildren(empty);
      return;
    }

    const cards = fleet.map((car) => {
      const known = original.get(car.name);
      const card = (known || examples[0]).cloneNode(true);
      card.dataset.vehicle = car.id;
      fleetById.set(card.dataset.vehicle, car);
      const specs = document.createElement("dl");
      specs.className = "vehicle-specs";
      renderSpecs(specs, car);
      card.querySelector(".vehicle-card-footer").before(specs);
      card.querySelector("h3").textContent = car.name;
      card.querySelector(".price").textContent = currency.format(car.daily_rate);
      card.querySelector(".vehicle-type").textContent = car.category;

      if (!known) {
        const placeholder = document.createElement("span");
        placeholder.textContent = "Photo unavailable";
        card.querySelector(".vehicle-photo").replaceChildren(placeholder);
        card.querySelector(".description").textContent = "Check availability for your rental dates.";
      }

      return card;
    });
    grid.replaceChildren(...cards);
  } catch {
    const message = document.createElement("p");
    message.className = "catalog-message";
    message.setAttribute("role", "status");
    message.textContent = "Live availability is temporarily unavailable. Displayed vehicles are examples.";
    grid.before(message);
  }
}

loadVehicleCatalog();
