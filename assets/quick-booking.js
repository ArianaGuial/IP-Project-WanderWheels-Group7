"use strict";

const quickBooking = document.querySelector(".quick-booking");
const quickFields = quickBooking.elements;
const quickStatus = quickBooking.querySelector("[role=status]");
const quickSubmit = quickBooking.querySelector('button[type="submit"]');
const quickToday = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(new Date());
const quickDay = 86_400_000;

quickFields.pickup.min = quickToday;
quickFields.return.min = quickToday;
quickBooking.noValidate = true;

function showQuickStatus(message, error = false) {
  quickStatus.textContent = message;
  quickStatus.classList.toggle("is-error", error);
}

function quickError(field, message) {
  field.setAttribute("aria-invalid", "true");
  field.setAttribute("aria-describedby", "quick-booking-status");
  showQuickStatus(message, true);
  field.focus();
}

async function fetchBookingData(path) {
  const response = await fetch("/api/rentals/" + path);
  if (!response.ok) {
    throw new Error("Live booking information is unavailable. Please try again.");
  }
  return response.json();
}

function updateQuickDateLimits() {
  const pickup = Date.parse(quickFields.pickup.value);
  if (!Number.isFinite(pickup) || quickFields.pickup.value < quickToday) {
    quickFields.return.min = quickToday;
    quickFields.return.removeAttribute("max");
    return;
  }

  quickFields.return.min = new Date(pickup + quickDay).toISOString().slice(0, 10);
  quickFields.return.max = new Date(pickup + 90 * quickDay).toISOString().slice(0, 10);
}

quickBooking.addEventListener("input", (event) => {
  event.target.removeAttribute("aria-invalid");
  if (event.target.getAttribute("aria-describedby") === "quick-booking-status") {
    event.target.removeAttribute("aria-describedby");
    showQuickStatus("");
  }
  if (event.target === quickFields.pickup) {
    updateQuickDateLimits();
  }
});

quickBooking.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (quickSubmit.disabled) {
    return;
  }

  const draft = new URLSearchParams(new FormData(quickBooking));
  const required = [
    [quickFields.book, "Select a vehicle."],
    [quickFields.pickupLocation, "Select a pickup location."],
    [quickFields.returnLocation, "Select a return location."],
    [quickFields.pickup, "Choose a pickup date."],
    [quickFields.return, "Choose a return date."],
  ];
  for (const [field, message] of required) {
    if (!field.value || field.validity.badInput) {
      quickError(field, message);
      return;
    }
  }

  const pickup = quickFields.pickup.value;
  const returnDate = quickFields.return.value;
  if (pickup < quickToday) {
    quickError(quickFields.pickup, "Pickup must be today or later.");
    return;
  }
  const days = (Date.parse(returnDate) - Date.parse(pickup)) / quickDay;
  if (days < 1 || days > 90) {
    quickError(quickFields.return, days < 1
      ? "Return must be after pickup."
      : "Choose a rental of 90 days or less.");
    return;
  }

  quickSubmit.disabled = true;
  showQuickStatus("Checking vehicle availability…");
  try {
    const fleet = await fetchBookingData("fleet?" + new URLSearchParams({ pickup, return: returnDate }));
    if (new URLSearchParams(new FormData(quickBooking)).toString() !== draft.toString()) {
      showQuickStatus("Your selections changed. Continue when you’re ready.");
      return;
    }
    if (!fleet.some((vehicle) => String(vehicle.id) === draft.get("book"))) {
      quickError(quickFields.book, "This vehicle is unavailable for those dates. Choose another vehicle or dates.");
      return;
    }
    window.location.assign(quickBooking.getAttribute("action") + "?" + draft);
  } catch (error) {
    showQuickStatus(error.message, true);
    quickStatus.focus();
  } finally {
    quickSubmit.disabled = false;
  }
});

Promise.all([fetchBookingData("fleet"), fetchBookingData("booking-locations")])
  .then(([fleet, locations]) => {
    for (const vehicle of fleet) {
      quickFields.book.add(new Option(vehicle.name, vehicle.id));
    }
    for (const { id, name } of locations) {
      quickFields.pickupLocation.add(new Option(name, id));
      quickFields.returnLocation.add(new Option(name, id));
    }
    quickSubmit.disabled = !fleet.length;
    if (!fleet.length) {
      showQuickStatus("No vehicles are available right now.", true);
    }
  })
  .catch((error) => showQuickStatus(error.message, true));
