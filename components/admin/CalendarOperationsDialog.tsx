"use client";

import type { CalendarCollectionDue } from "@/lib/sales/collections";
import { CalendarCollectionRow } from "./CalendarCollectionRow";
import { ActivityRow, groupByDate } from "./DashboardCalendar";
import { DashboardFormModal } from "./dashboard-form";
import type { CalendarClient, CalendarReminder } from "./calendar-types";

const reminderDate = new Intl.DateTimeFormat("es-CL", { dateStyle: "medium", timeZone: "UTC" });

export function CalendarOperationsDialog({ collectionDay, kind, from, to, period, client, clients, reminders, dues, showExecutive, onClose, onEditReminder, onDeleteReminder }: {
  collectionDay?: string | null;
  kind: "collections" | "reminders";
  from: string;
  to: string;
  period: string;
  client: string;
  clients: CalendarClient[];
  reminders: CalendarReminder[];
  dues: CalendarCollectionDue[];
  showExecutive: boolean;
  onClose: () => void;
  onEditReminder: (reminder: CalendarReminder) => void;
  onDeleteReminder: (reminder: CalendarReminder) => void;
}) {
  const inPeriod = (date: string) => date >= from && date < to;
  const selectedDues = dues.filter(due => (!client || due.clientKey === client) && (!collectionDay || due.dueOn === collectionDay));
  const overdue = selectedDues.filter(({ status }) => !collectionDay && status === "OVERDUE");
  const upcoming = selectedDues.filter(({ status, dueOn }) => collectionDay || (status !== "OVERDUE" && inPeriod(dueOn)));
  const selectedReminders = reminders.filter(({ date, clientKey }) => (!client || clientKey === client) && inPeriod(date));
  const reminderDays = groupByDate(selectedReminders, ({ date }) => date);

  return <DashboardFormModal eyebrow="Calendario" title={kind === "collections" ? "Cobros" : "Recordatorios"} onClose={onClose}>
    <div className="space-y-4 overflow-y-auto p-4">
      {kind === "collections" ? <>
        {overdue.length > 0 && <section className="space-y-2">
          <h3 className="text-sm font-semibold text-rose-800">Cobros vencidos</h3>
          <ul className="space-y-2">
            {overdue.map((due) => <CalendarCollectionRow key={due.id} due={due} showExecutive={showExecutive} />)}
          </ul>
        </section>}
        <section className="space-y-2">
          <h3 className="text-sm font-semibold capitalize">{collectionDay ? reminderDate.format(new Date(collectionDay + "T00:00:00Z")) : period}</h3>
          {upcoming.length ? <ul className="space-y-2">
            {upcoming.map((due) => <CalendarCollectionRow key={due.id} due={due} showExecutive={showExecutive} />)}
          </ul> : <p className="text-sm text-muted">Sin cobros en este periodo.</p>}
        </section>
      </> : <>
        {!selectedReminders.length && <p className="text-sm text-muted">Sin recordatorios en este periodo.</p>}
        {[...reminderDays].map(([date, entries]) => <section key={date} className="space-y-2">
          <h3 className="text-sm font-semibold capitalize">{reminderDate.format(new Date(date + "T00:00:00Z"))}</h3>
          <ul className="space-y-2">
            {entries.map((reminder) => <ActivityRow key={reminder.id} activity={reminder} clients={clients}
              onEdit={() => onEditReminder(reminder)} onDelete={() => onDeleteReminder(reminder)} />)}
          </ul>
        </section>)}
      </>}
    </div>
  </DashboardFormModal>;
}
