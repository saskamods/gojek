/**
 * Adversarial "Dirty Dozen" Security Test Suite Specification for Gojek Mandiri
 * Verifies that Firestore security rules reject all privilege escalation,
 * shadow fields, PII leakage, and temporal/identity spoofing payloads.
 */

export interface DirtyDozenCase {
  id: string;
  description: string;
  collection: 'drivers' | 'driver_accounts' | 'orders' | 'admins';
  operation: 'create' | 'update' | 'get' | 'list' | 'delete';
  expected: 'PERMISSION_DENIED';
  payload?: Record<string, unknown>;
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 'DD-01',
    description: 'Unauthenticated client attempts to create a driver listing',
    collection: 'drivers',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { name: 'Rogue Driver', isActive: true }
  },
  {
    id: 'DD-02',
    description: 'Verified non-admin user attempts to create a driver listing',
    collection: 'drivers',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { name: 'Self Registered Driver', isActive: true }
  },
  {
    id: 'DD-03',
    description: 'Admin email with email_verified=false attempts write',
    collection: 'drivers',
    operation: 'create',
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 'DD-04',
    description: 'Non-admin user attempts to read private driver_accounts PII',
    collection: 'driver_accounts',
    operation: 'get',
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 'DD-05',
    description: 'Assigned driver attempts to mutate isActive or driverEmail',
    collection: 'drivers',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { isActive: false, driverEmail: 'hijack@example.com' }
  },
  {
    id: 'DD-06',
    description: 'Shadow ghost field injected into driver creation payload',
    collection: 'drivers',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { isSuperAdmin: true }
  },
  {
    id: 'DD-07',
    description: 'Invalid WhatsApp number not starting with 62 rejected',
    collection: 'drivers',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { whatsappNumber: '08123456789' }
  },
  {
    id: 'DD-08',
    description: 'Document ID containing invalid characters rejected by isValidId',
    collection: 'drivers',
    operation: 'create',
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 'DD-09',
    description: 'Client-spoofed createdAt timestamp rejected',
    collection: 'drivers',
    operation: 'create',
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 'DD-10',
    description: 'Non-admin blanket list query without isActive == true rejected',
    collection: 'drivers',
    operation: 'list',
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 'DD-11',
    description: 'Customer creates order log spoofing another customerId',
    collection: 'orders',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { customerId: 'other_user_uid' }
  },
  {
    id: 'DD-12',
    description: 'Customer updates order log after terminal completed status',
    collection: 'orders',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { status: 'whatsapp_initiated' }
  }
];
