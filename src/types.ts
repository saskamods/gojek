import { Timestamp } from 'firebase/firestore';

export interface Driver {
  id: string;
  name: string;
  whatsappNumber: string;
  vehicleModel: string;
  plateNumber: string;
  areaName: string;
  lat: number;
  lng: number;
  isAvailable: boolean;
  isActive: boolean;
  createdBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface DriverAccount {
  id: string;
  driverId: string;
  driverEmail: string;
  fullName: string;
  whatsappNumber: string;
  notes: string;
  accountStatus: 'active' | 'suspended';
  createdBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface CustomerLocation {
  label: string;
  lat: number;
  lng: number;
  source: 'gps' | 'preset' | 'manual';
}

export interface AreaPreset {
  id: string;
  label: string;
  city: string;
  lat: number;
  lng: number;
}

export const FIELD_LIMITS = {
  NAME_MIN: 2,
  NAME_MAX: 80,
  FULL_NAME_MAX: 100,
  EMAIL_MAX: 160,
  WHATSAPP_MIN: 9,
  WHATSAPP_MAX: 20,
  WHATSAPP_REGEX: /^62[0-9]{7,16}$/,
  VEHICLE_MIN: 2,
  VEHICLE_MAX: 60,
  PLATE_MIN: 3,
  PLATE_MAX: 20,
  AREA_MIN: 2,
  AREA_MAX: 80,
  NOTES_MAX: 300,
  ADDRESS_MIN: 2,
  ADDRESS_MAX: 160,
} as const;
