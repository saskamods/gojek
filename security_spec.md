# Security Specification — Gojek Mandiri

## 1. Data Invariants
1. **Admin-Only Driver Account Creation**: Only verified administrators (`saskamods@gmail.com` with `email_verified == true` or an explicit UID in `/admins/{uid}`) may create or delete `/drivers/{driverId}` and `/driver_accounts/{driverId}` documents.
2. **PII Isolation**: Private driver registration records (`/driver_accounts/{driverId}`) are strictly restricted to administrators; customers and unauthenticated visitors can never read or list `/driver_accounts`.
3. **Active Listing Enforcement**: Public `list` and `get` queries on `/drivers` are restricted at the rule level (`resource.data.isActive == true || isAdmin() || isAssignedDriver()`), preventing disabled or suspended driver profiles from being scraped.
4. **Driver Self-Update Scoping**: A verified driver may update only `isAvailable`, `lat`, `lng`, `areaName`, and `updatedAt` on their own `/drivers/{driverId}` document, and cannot alter `driverEmail`, `whatsappNumber`, `isActive`, `createdBy`, or `createdAt`.
5. **Order Log Integrity**: An `/orders/{orderId}` document can only be created by an authenticated verified customer matching `customerId == request.auth.uid`, referencing an existing active `/drivers/{driverId}` document via `exists()`/`get()`, and cannot be modified once reaching a terminal status (`completed` or `cancelled`).
6. **Strict Timestamp & Key Hygiene**: All `createdAt` / `updatedAt` fields must equal `request.time`, all keys are strictly checked with `hasAll` + `hasOnly`, and all IDs match `^[a-zA-Z0-9_\-]+$`.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated Driver Creation**: Anonymous client attempts `POST /drivers/drv_1` -> Denied (`isAdmin()` required).
2. **Non-Admin Customer Creating Driver**: Verified non-admin user attempts `POST /drivers/drv_2` -> Denied (`isAdmin()` required).
3. **Unverified Admin Email Spoof**: User with `email: "saskamods@gmail.com"` and `email_verified: false` attempts `POST /drivers/drv_3` -> Denied (`email_verified == true` required).
4. **Driver Reading Private Account PII**: Non-admin user attempts `GET /driver_accounts/drv_1` -> Denied (`isAdmin()` required).
5. **Driver Self-Privilege Escalation**: Assigned driver attempts `UPDATE /drivers/drv_1` changing `isActive` or `driverEmail` -> Denied (`affectedKeys().hasOnly(...)`).
6. **Shadow Ghost Field Injection**: Admin attempts `POST /drivers/drv_4` with extra key `isSuperAdmin: true` -> Denied (`keys().hasOnly(...)`).
7. **Invalid WhatsApp Format**: Admin attempts `POST /drivers/drv_5` with `whatsappNumber: "08123"` (not matching `^62[0-9]{7,16}$`) -> Denied.
8. **Invalid Document ID Poisoning**: Admin attempts `POST /drivers/bad$id` -> Denied (`isValidId` regex).
9. **Client Timestamp Spoofing**: Admin attempts `POST /drivers/drv_6` with client-forged `createdAt` instead of `request.time` -> Denied.
10. **Blanket List of Inactive Drivers**: Non-admin queries `/drivers` without `where("isActive", "==", true)` -> Denied (`resource.data.isActive == true`).
11. **Order Log Spoofing Another Customer**: User A attempts `POST /orders/ord_1` with `customerId: "user_B"` -> Denied (`customerId == request.auth.uid`).
12. **Mutating Terminal Order**: User A attempts `UPDATE /orders/ord_1` after `status == "completed"` -> Denied (terminal state lock).
