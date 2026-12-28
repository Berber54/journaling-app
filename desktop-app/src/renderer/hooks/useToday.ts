import { useEffect, useState } from 'react';
import { dayNumber } from '../lib/dates';

const today = () => dayNumber(new Date());

/** Today's day number. Changes at midnight, so an app left open doesn't keep showing yesterday's figures. */
export function useToday(): number {
  const [day, setDay] = useState(today);
  useEffect(() => {
    const check = () => setDay(today()); // draws the page again only if the day has changed
    const timer = setInterval(check, 60_000);
    window.addEventListener('focus', check); // the timer stops while the computer sleeps
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', check);
    };
  }, []);
  return day;
}
