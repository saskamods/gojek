import { AreaPreset, FIELD_LIMITS } from '../types';

export const AREA_PRESETS: AreaPreset[] = [
  {
    id: 'alun-alun-malangbong',
    label: 'Alun-Alun Malangbong',
    city: 'Malangbong, Garut',
    lat: -7.0569,
    lng: 108.0819,
  },
  {
    id: 'pasar-malangbong',
    label: 'Pasar Malangbong',
    city: 'Malangbong, Garut',
    lat: -7.0584,
    lng: 108.0845,
  },
  {
    id: 'stasiun-cipeundeuy',
    label: 'Stasiun Cipeundeuy',
    city: 'Malangbong, Garut',
    lat: -7.0512,
    lng: 108.0758,
  },
  {
    id: 'terminal-malangbong',
    label: 'Terminal Malangbong',
    city: 'Malangbong, Garut',
    lat: -7.0608,
    lng: 108.0882,
  },
  {
    id: 'simpang-bunisari',
    label: 'Simpang Bunisari',
    city: 'Malangbong, Garut',
    lat: -7.0465,
    lng: 108.0934,
  },
];

/**
 * Haversine distance between two WGS84 coordinates in kilometers.
 */
export function calculateDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function formatDistanceKm(km: number): string {
  if (km < 1) {
    return `${Math.max(50, Math.round(km * 1000))} m`;
  }
  return `${km.toFixed(1)} km`;
}

export function estimateArrivalMinutes(km: number): number {
  return Math.max(2, Math.round(km * 2.8 + 2));
}

export function normalizeWhatsappNumber(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) {
    return `62${digits.slice(1)}`;
  }
  if (digits.startsWith('8')) {
    return `62${digits}`;
  }
  return digits;
}

export function isValidWhatsappNumber(raw: string): boolean {
  const normalized = normalizeWhatsappNumber(raw);
  return (
    normalized.length >= FIELD_LIMITS.WHATSAPP_MIN &&
    normalized.length <= FIELD_LIMITS.WHATSAPP_MAX &&
    FIELD_LIMITS.WHATSAPP_REGEX.test(normalized)
  );
}

export interface WhatsappOrderMessageParams {
  driverName: string;
  driverArea: string;
  customerName: string;
  pickupLabel: string;
  destinationLabel: string;
  distanceKm: number;
  notes?: string;
}

export function buildWhatsappChatUrl(
  whatsappNumber: string,
  params: WhatsappOrderMessageParams
): string {
  const cleanNumber = normalizeWhatsappNumber(whatsappNumber);
  const lines = [
    `Halo Kak ${params.driverName}, saya mau pesan Gojek Mandiri.`,
    '',
    `Pemesan: ${params.customerName.trim() || 'Penumpang Gojek Mandiri'}`,
    `Titik Jemput: ${params.pickupLabel.trim() || 'Lokasi saat ini'}`,
    `Tujuan: ${params.destinationLabel.trim() || 'Akan diinfokan di chat'}`,
    `Jarak dari titik jemput: ${formatDistanceKm(params.distanceKm)} (area ${params.driverArea})`,
  ];

  if (params.notes && params.notes.trim().length > 0) {
    lines.push(`Catatan: ${params.notes.trim()}`);
  }

  lines.push('', 'Apakah bersedia menjemput sekarang?');
  return `https://wa.me/${cleanNumber}?text=${encodeURIComponent(lines.join('\n'))}`;
}
