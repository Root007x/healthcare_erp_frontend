import type { VitalMeasurements, VitalSigns } from "@/api/types";

/**
 * Vital signs in the backend's fixed units and bounds (`app/schemas/vital_signs.py`).
 * Shared by the chart's overview and its vital signs tab.
 */
export interface VitalField {
  key: keyof VitalMeasurements;
  label: string;
  /** Short, for a column head. */
  short: string;
  unit: string;
  min: number;
  max: number;
  /** Decimal places allowed; 0 for whole numbers. */
  places: number;
}

export const VITAL_FIELDS: VitalField[] = [
  { key: "systolic_mmhg", label: "Systolic", short: "Sys", unit: "mmHg", min: 40, max: 300, places: 0 },
  { key: "diastolic_mmhg", label: "Diastolic", short: "Dia", unit: "mmHg", min: 20, max: 200, places: 0 },
  { key: "pulse_bpm", label: "Pulse", short: "Pulse", unit: "/min", min: 20, max: 300, places: 0 },
  { key: "respiratory_rate", label: "Breathing rate", short: "Resp", unit: "/min", min: 4, max: 80, places: 0 },
  { key: "temperature_c", label: "Temperature", short: "Temp", unit: "°C", min: 25, max: 45, places: 1 },
  { key: "spo2_percent", label: "SpO₂", short: "SpO₂", unit: "%", min: 50, max: 100, places: 0 },
  { key: "weight_kg", label: "Weight", short: "Weight", unit: "kg", min: 0.3, max: 500, places: 2 },
  { key: "height_cm", label: "Height", short: "Height", unit: "cm", min: 20, max: 272, places: 1 },
  { key: "blood_glucose_mmol_l", label: "Blood glucose", short: "Glucose", unit: "mmol/L", min: 0.5, max: 60, places: 1 },
  { key: "pain_score", label: "Pain", short: "Pain", unit: "/10", min: 0, max: 10, places: 0 },
];

export const vitalField = (key: keyof VitalMeasurements) => VITAL_FIELDS.find((f) => f.key === key)!;

/** Typed text for one measurement: null when empty, else the number or a problem to show. */
export function parseVital(f: VitalField, text: string): { value: number | null; problem: string | null } {
  const t = text.trim();
  if (!t) return { value: null, problem: null };
  if (!/^\d+(\.\d+)?$/.test(t)) return { value: null, problem: "Enter a number." };
  const n = Number(t);
  const decimals = t.includes(".") ? t.split(".")[1].length : 0;
  if (decimals > f.places) {
    return { value: null, problem: f.places === 0 ? "Whole numbers only." : `At most ${f.places} decimal place${f.places === 1 ? "" : "s"}.` };
  }
  if (n < f.min || n > f.max) return { value: null, problem: `From ${f.min} to ${f.max} ${f.unit}.` };
  return { value: n, problem: null };
}

/** "128/84" when both were taken. */
export function bloodPressure(v: VitalMeasurements): string | null {
  return v.systolic_mmhg != null && v.diastolic_mmhg != null ? `${v.systolic_mmhg}/${v.diastolic_mmhg}` : null;
}

/** The measurements a reading has, as label and value-with-unit, blood pressure as one. */
export function readingParts(v: VitalSigns): { label: string; value: string }[] {
  const parts: { label: string; value: string }[] = [];
  const bp = bloodPressure(v);
  if (bp) parts.push({ label: "Blood pressure", value: `${bp} mmHg` });
  for (const f of VITAL_FIELDS) {
    if (f.key === "systolic_mmhg" || f.key === "diastolic_mmhg") continue;
    const n = v[f.key];
    if (n == null) continue;
    parts.push({ label: f.label, value: f.unit.startsWith("/") || f.unit === "%" ? `${n}${f.unit}` : `${n} ${f.unit}` });
  }
  if (v.bmi != null) parts.push({ label: "BMI", value: `${v.bmi}` });
  return parts;
}
