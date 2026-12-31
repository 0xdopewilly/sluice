import { googleDay, icsDay } from '../calendar';

/* Day 2 is easy to forget. These put it in the person's own calendar. */
export const Remind = ({ at }: { at: number }) => (
  <span className="remind">Remind me: <a href={googleDay(at)} target="_blank" rel="noreferrer">Google Calendar</a> <a href={icsDay(at)} download="sluice-day-2.ics">Other calendars</a></span>
);
