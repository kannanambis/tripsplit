/** Today's date in the user's LOCAL timezone as YYYY-MM-DD (toISOString() is UTC and gives yesterday in Asia before 08:00). */
export const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
