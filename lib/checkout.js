"use strict";

const { randomUUID } = require("node:crypto");

const sessionsUrl = "https://api.xendit.co/sessions";
const sessionId = /^ps-[a-f0-9]{24}$/i;
const testCheckoutHosts = new Set(["checkout-staging.xendit.co", "dev.xen.to"]);
const lifetime = 30 * 60 * 1000;

function checkoutSettings() {
  const key = (process.env.XENDIT_SECRET_KEY || process.env.XENDIT_API_KEY || "").trim();
  const amount = Number(process.env.XENDIT_DEPOSIT_PHP || "500");
  if (!key.startsWith("xnd_development_") || !Number.isSafeInteger(amount) || amount < 1) {
    return null;
  }
  return { key, amount };
}

function checkoutLink(value) {
  if (!URL.canParse(value)) {
    return null;
  }
  const url = new URL(value);
  return url.protocol === "https:" && testCheckoutHosts.has(url.host) &&
    !url.username && !url.password ? url.href : null;
}

async function callXendit(key, path, body) {
  const response = await fetch(sessionsUrl + path, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Basic " + Buffer.from(key + ":").toString("base64"),
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "error",
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) {
    throw Object.assign(new Error("Xendit checkout request failed."), { providerStatus: response.status });
  }
  return response.json();
}

function publicPayment(payment, settings, reservation, user) {
  return {
    enabled: Boolean(settings),
    status: payment?.status || "unpaid",
    amount: payment?.amount ?? (settings ? Math.min(reservation.total, settings.amount) : null),
    canStart: Boolean(settings && !user.staff && reservation.status === "Upcoming"),
    checkoutUrl: !user.staff && reservation.status === "Upcoming" && payment?.status === "pending"
      ? checkoutLink(payment.checkout_url)
      : null,
  };
}

async function readDeposit(connection, reservationId) {
  const [rows] = await connection.execute(
    "SELECT * FROM reservation_deposits WHERE reservation_id = ?",
    [reservationId],
  );
  return rows[0];
}

async function syncDeposit(connection, payment, key) {
  if (payment?.status !== "pending") {
    return payment;
  }

  if (!payment.session_id) {
    if (new Date(payment.expires_at.replace(" ", "T") + "Z").getTime() < Date.now()) {
      await connection.execute(
        "UPDATE reservation_deposits SET status = 'expired' WHERE reservation_id = ?",
        [payment.reservation_id],
      );
      return { ...payment, status: "expired" };
    }
    return payment;
  }

  const session = await callXendit(key, "/" + encodeURIComponent(payment.session_id));
  if (
    session.payment_session_id !== payment.session_id || session.reference_id !== payment.reference_id ||
    session.amount !== payment.amount || session.currency !== "PHP" || session.session_type !== "PAY"
  ) {
    throw new Error("Xendit session could not be verified.");
  }

  if (session.status === "COMPLETED" && typeof session.payment_id === "string" && session.payment_id) {
    await connection.execute(
      "UPDATE reservation_deposits SET status = 'paid', paid_at = UTC_TIMESTAMP() WHERE reservation_id = ?",
      [payment.reservation_id],
    );
    return { ...payment, status: "paid" };
  }

  if (["EXPIRED", "CANCELED"].includes(session.status)) {
    await connection.execute(
      "UPDATE reservation_deposits SET status = 'expired' WHERE reservation_id = ?",
      [payment.reservation_id],
    );
    return { ...payment, status: "expired" };
  }
  return payment;
}

async function createDeposit(connection, reservation, key, amount) {
  const reference = "ww-r" + reservation.id + "-" + randomUUID();
  const expiresAt = new Date(Date.now() + lifetime).toISOString();
  await connection.execute(
    "REPLACE INTO reservation_deposits (reservation_id, reference_id, amount, status, expires_at)" +
      " VALUES (?, ?, ?, 'pending', ?)",
    [reservation.id, reference, amount, expiresAt.slice(0, 19).replace("T", " ")],
  );

  let session;
  try {
    // This integration uses sandbox customer data for every test transaction.
    session = await callXendit(key, "", {
      reference_id: reference,
      session_type: "PAY",
      mode: "PAYMENT_LINK",
      currency: "PHP",
      country: "PH",
      amount,
      capture_method: "AUTOMATIC",
      description: "Wander Wheels test deposit for R-" + reservation.id,
      expires_at: expiresAt,
      customer: {
        reference_id: "ww-sandbox-" + randomUUID(),
        type: "INDIVIDUAL",
        individual_detail: { given_names: "Wander Wheels", surname: "Test Customer" },
      },
    });
  } catch (error) {
    if ([400, 401, 403, 422].includes(error.providerStatus)) {
      await connection.execute(
        "UPDATE reservation_deposits SET status = 'expired' WHERE reservation_id = ?",
        [reservation.id],
      );
    }
    // Keep uncertain requests pending until the requested provider expiry.
    return { unavailable: true };
  }

  if (!sessionId.test(session.payment_session_id)) {
    return { unavailable: true };
  }
  const url = checkoutLink(session.payment_link_url);
  await connection.execute(
    "UPDATE reservation_deposits SET session_id = ?, checkout_url = ? WHERE reservation_id = ?",
    [session.payment_session_id, url, reservation.id],
  );
  return url ? { status: "pending", amount, checkout_url: url } : { unavailable: true };
}

async function reservationDeposit(connection, reservation, user, start, fail) {
  const settings = checkoutSettings();
  if (!settings) {
    if (start) {
      fail(503, "Checkout is unavailable.");
    }
    return publicPayment(null, settings, reservation, user);
  }

  if (start && (user.staff || reservation.status !== "Upcoming")) {
    fail(409, "Only the customer can pay a deposit for an upcoming reservation.");
  }

  let payment = await readDeposit(connection, reservation.id);
  payment = await syncDeposit(connection, payment, settings.key);
  if (start && (!payment || payment.status === "expired")) {
    payment = await createDeposit(
      connection, reservation, settings.key, Math.min(reservation.total, settings.amount),
    );
  }
  if (payment?.unavailable || (start && payment?.status === "pending" && !payment.checkout_url)) {
    return { unavailable: true };
  }
  return publicPayment(payment, settings, reservation, user);
}

async function depositBlocksCancellation(connection, reservationId) {
  const settings = checkoutSettings();
  if (!settings) {
    return false;
  }

  const payment = await syncDeposit(
    connection, await readDeposit(connection, reservationId), settings.key,
  );
  return ["paid", "pending"].includes(payment?.status);
}

module.exports = { checkoutSettings, reservationDeposit, depositBlocksCancellation };
