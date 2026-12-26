// AIP Chile GEN 2.1, edición del 26-11-2026. El 17 de septiembre de 2027 se incluye conforme a la Ley 20.983.
const nationalHolidays = new Map([
  ["2026-12-08", "Inmaculada Concepción"],
  ["2026-12-25", "Navidad"],
  ["2027-01-01", "Año Nuevo"],
  ["2027-03-26", "Viernes Santo"],
  ["2027-03-27", "Sábado Santo"],
  ["2027-05-01", "Día del Trabajo"],
  ["2027-05-21", "Día de las Glorias Navales"],
  ["2027-06-21", "Día Nacional de los Pueblos Indígenas"],
  ["2027-06-28", "San Pedro y San Pablo"],
  ["2027-07-16", "Día de la Virgen del Carmen"],
  ["2027-08-15", "Asunción de la Virgen"],
  ["2027-09-17", "Feriado adicional de Fiestas Patrias"],
  ["2027-09-18", "Independencia Nacional"],
  ["2027-09-19", "Día de las Glorias del Ejército"],
  ["2027-10-11", "Encuentro de Dos Mundos"],
  ["2027-10-31", "Día de las Iglesias Evangélicas y Protestantes"],
  ["2027-11-01", "Día de Todos los Santos"],
  ["2027-12-08", "Inmaculada Concepción"],
  ["2027-12-25", "Navidad"],
]);

export function chileanPublicHoliday(day: string) {
  return nationalHolidays.get(day);
}

export const holidayDates = Array.from(nationalHolidays.keys());
