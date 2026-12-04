# Local Wander Wheels setup (XAMPP)

`login.sql` creates the authentication tables. `rentals.sql` adds the fleet, reservations, inquiries, driver profiles, and staff access. `vehicle-specs.sql` adds optional public-facing vehicle specifications.

## Import and run

1. Start **MySQL** in the XAMPP Control Panel. Start Apache to access phpMyAdmin.
2. Open `http://localhost/phpmyadmin`, choose **Import**, and select
   `database/login.sql`, `database/rentals.sql`, `database/vehicle-specs.sql`, and `database/reservation-locations.sql` in that order. Existing installations can apply the new migration files individually. They preserve existing vehicles, accounts, and reservations.
3. The default connection is `127.0.0.1:3306`, user `root`, with an empty password.
   If your settings differ, copy `.env.example` to `.env` and edit the connection values.
   Set `SESSION_SECRET` to a long random value. `.env` is excluded from Git.
4. Run `npm install` if dependencies are not already installed, then `npm start`.
   Restart an already running Node server to load these changes.
5. Visit `http://localhost:4501/login` through the Node server, rather than opening
   the HTML directly or using Live Server.

The optional `.env` loader uses Node.js 20.12+; Node.js 24 is installed in this workspace.
XAMPP runs MySQL; Node/Express serves the site and handles authentication.

## Sample account

- Email: `demo@wanderwheels.test`
- Password: `Wander123!`
- Display name: Demo Traveler

You can also create an account at `/signup`. Passwords must contain 8–128 characters.
Passwords are stored as salted scrypt hashes, never as plaintext. Re-importing the
SQL file does not overwrite an existing account or its password.

## Signup

Open `http://localhost:4501/signup` and enter your first name, last name, email,
password, and password confirmation. Signup saves the account in the same `users`
table used by login, signs you in, and opens driver profile setup. Email addresses must be unique.
Password confirmation is checked but not stored. After signing out, use the saved
email and password to log back in. No additional SQL import is required.

## Behavior

- Login and signup submit POST requests, validate input, and create a fresh session.
- The signed-in user's profile appears at the top right of every public page header.
  Open it to see the account email or sign out.
- `/api/auth-status` reads the signed-in user's record from MySQL and excludes the password hash.
- Guests can browse the fleet and submit a rental inquiry. Sign-in sends customers to `/dashboard` and staff to `/manage`.
- Hosted installations also need both SQL imports. Grant staff access in the database used by that deployment, since local staff accounts do not carry over.
- Sessions currently live in Node's memory. Restarting Node signs users out; database
  accounts remain. A persistent session store and HTTPS cookie configuration can be
  added when deploying beyond local development.

## Checks

Run `node --test tests/auth.test.js` for password and HTTP authentication tests.
These tests use an injected database adapter and do not change your XAMPP data.
Actual MySQL login requires importing the SQL and running MySQL first.

## Staff dashboard

Create a separate account through signup. In phpMyAdmin, open the `wander_wheels` database,
select **SQL**, and run the following statement with the staff account's email.

```sql
INSERT IGNORE INTO rental_staff (user_id)
SELECT id FROM users WHERE email = 'your-staff-email@example.com';
```

Open `http://localhost:4501/manage` while signed in to that account. The dashboard includes
fleet and maintenance, reservation details and status changes, customer accounts, users,
driver licenses, and rental inquiries.

The seed fleet uses sample plates, model years, mileage, and reference specifications. In **Fleet**, staff can edit the number of seats (including the driver), fuel tank size in litres, fuel type, and transmission. Blank values are omitted from the public cards.
Reservation totals are calculated from the daily rate. Contact inquiries store a preferred
payment method and appear in the staff dashboard.

## Reservation locations

`database/reservation-locations.sql` stores pickup and return locations for bookings
started from either public landing page or made within the rental workspace. Apply it
before deploying the updated booking form. Older reservations remain visible even
when they have no saved locations.

## Demo vehicle references

The sample fleet uses these reference trims. Brochures from nearby model years or other markets
help fill in sample values where an exact historical Philippine brochure was unavailable.
Verify the actual rental vehicle's trim before reusing these values for a real fleet.
On a database with the earlier vehicle specs import, reapply `vehicle-specs.sql` to fill blank
sample values. Existing populated fields and vehicles outside the sample fleet are preserved.

| Sample vehicle | Reference trim |
| --- | --- |
| Chevrolet Trailblazer | [1.3 Turbo FWD](https://www.chevrolet.com/content/dam/chevrolet/na/us/english/index/shopping-tools/download-catalog/10-pdf/2023-chevrolet-trailblazer-ebrochure.pdf) |
| Ford Ranger | [XLT 2.0 diesel 4x2 AT](https://www.ford.com.ph/showroom/trucks/ford-ranger/xlt/) and [Ranger diesel tank reference](https://www.fordservicecontent.com/Ford_Content/vdirsnet/OwnerManual/Home/Content?ProcUid=G2154334&Uid=G2154332&buildtype=web&countryCode=POL&div=f&languageCode=pl&userMarket=POL&vFilteringEnabled=False&variantid=8281) |
| Honda Civic | [V Turbo CVT](https://www.hondaphil.com/app/default/files-module/local/car_brochures/The-New-Civic-eHE_2024.pdf) |
| Hyundai Accent | [1.4 MPi 6AT](https://www.hyundai.com/content/dam/hyundai/bh/en/data/marketing/brochure/product/accent/HCi_ACCENT_2018_8P_brochure.pdf) |
| Kia Sorento | [2.2 EX AT](https://www.kia.com/content/dam/kwcms/ph/en/pdf/2024_Brochures/FA_Sorento_2024.pdf) |
| Mitsubishi Montero | [Montero Sport GLS 2WD AT](https://www.mitsubishi-motors.com.ph/content/dam/mitsubishi-motors-ph/images/brochures/26my-brochures/25MY%20Montero%20Sport_Brochure_20250903.pdf) |
| Nissan Navara | [VE Calibre 4x2 AT](https://www.nissan.ph/content/dam/Nissan/ph/brochures/Navara%20BMC%20DigitalBrochure_1659322757.pdf) |
| Suzuki Ertiga | [GLX Hybrid AT](https://auto.suzuki.com.ph/pages/ertiga-hybrid-launch) |
| Toyota Corolla | [Corolla Altis gasoline CVT](https://content.toyota.com.ph/uploads/vehicles/2/001_2_1749528155414_000.pdf) |

## Map, Address Search & Routing (Contact page)

The `/contact` page uses **Leaflet + OpenStreetMap + Photon + OSRM**:

- `GET /api/maps/config` provides the Cebu hub coordinates and OpenStreetMap tile configuration.
- `GET /api/maps/search` queries Photon for Cebu pickup and delivery address suggestions.
- `GET /api/maps/route` queries OSRM for driving routes, distance, and travel time previews.

## Xendit sandbox deposits

Apply `database/checkout.sql` after the rental schema. This adds a table and preserves
existing bookings. Restart Node after setting `XENDIT_SECRET_KEY` or `XENDIT_API_KEY`
to a Xendit Test Mode secret with Money-in products set to Write. The optional
`XENDIT_DEPOSIT_PHP` sets a fixed deposit in whole pesos. The default is PHP 500 and
the amount is capped at the rental total.

In My Rentals, open an upcoming booking and choose **Pay deposit**. Use the
Xendit checkout in the new tab, then return and choose **Refresh payment status**.
Staff can view the same deposit status in the reservation details. The server verifies
the session directly with Xendit before marking a deposit paid. Checkout uses synthetic
customer details and only accepts Test Mode keys. A pending or paid deposit blocks
rental cancellation. Refunds are outside the sandbox workflow.
