/**
 * The waiting-room feed (guide 3.4), as the backend's `queue_display.py`: no sign-in, the
 * hospital's display key in `X-Display-Key`; queue numbers only, never names or urgency,
 * and the waiting numbers lowest first rather than in calling order.
 */
import type { DisplayBoard, QueueDisplay } from "@/api/types";
import { byId } from "../domain";
import { fail, notFound } from "../lib/errors";
import { route, type Ctx } from "../lib/http";
import { nowIso, today } from "../lib/time";
import { db } from "../store";

/** The demo hospital's `QUEUE_DISPLAY_KEY`. */
export const DEMO_DISPLAY_KEY = "demo-display-key";
const NUMBERS_SHOWN = 5;

export const queueDisplayHandlers = [
  route(
    "get",
    "/queue-display",
    (ctx: Ctx): QueueDisplay => {
      if (ctx.request.headers.get("X-Display-Key") !== DEMO_DISPLAY_KEY) throw fail(401, "Invalid display key");
      const departmentId = ctx.query.get("department_id");
      if (departmentId && !byId(db.departments, departmentId)) throw notFound("Department not found");
      const day = today();
      const doctors = db.staff
        .filter((s) => s.doctor && s.is_active)
        .filter((s) => !departmentId || s.doctor!.department_ids.includes(departmentId))
        .sort((a, b) => a.full_name.localeCompare(b.full_name));
      const boards: DisplayBoard[] = [];
      for (const d of doctors) {
        const places = db.appointments
          .filter((a) => a.doctor_id === d.id && a.queue_date === day && a.queue_number !== null && a.status !== "cancelled")
          .sort((x, y) => x.queue_number! - y.queue_number!);
        if (!places.length) continue;
        const waiting = places.filter((a) => a.status === "checked_in");
        boards.push({
          doctor: { id: d.id, full_name: d.full_name },
          now_seeing: places.find((a) => a.status === "in_consultation")?.queue_number ?? null,
          waiting_numbers: waiting.slice(0, NUMBERS_SHOWN).map((a) => a.queue_number!),
          waiting: waiting.length,
        });
      }
      return { date: day, updated_at: nowIso(), doctors: boards };
    },
    { public: true, noStore: true },
  ),
];
