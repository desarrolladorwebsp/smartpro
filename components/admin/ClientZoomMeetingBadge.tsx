import { meetingPlatformLabel } from "@/lib/meeting-platform";
import { Video } from "lucide-react";

import type { ZoomMeetingTime } from "@/lib/clients/zoom-meetings";

const meetingDate = new Intl.DateTimeFormat("es-CL", { dateStyle: "medium", timeZone: "UTC" });

export function ClientZoomMeetingBadge({ meeting, compact = false }: { meeting: ZoomMeetingTime; compact?: boolean }) {
  const when = `${meetingDate.format(new Date(meeting.date + "T00:00:00Z"))} · ${meeting.time}`;
  return compact
    ? <span role="img" aria-label={`Reunión de ${meetingPlatformLabel(meeting.platform ?? "zoom")} · ${when}`} title={`Reunión de ${meetingPlatformLabel(meeting.platform ?? "zoom")} · ${when}`}
        className="inline-grid size-6 shrink-0 self-center place-items-center rounded-md bg-sky-100 text-sky-800">
        <Video size={14} aria-hidden="true" />
      </span>
    : <span className="inline-flex max-w-full items-center gap-1.5 rounded-lg bg-sky-100 px-2 py-1 text-xs font-semibold text-sky-900">
        <Video size={14} className="shrink-0" aria-hidden="true" />
        <span>{meetingPlatformLabel(meeting.platform ?? "zoom")} · <time dateTime={`${meeting.date}T${meeting.time}`}>{when}</time></span>
      </span>;
}
