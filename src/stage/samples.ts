/** Invented messages for the preview. The app never shows real ones here. */
export interface SampleMessage {
  id: string;
  from: string;
  text: string;
  date: Date;
  /** Sent by a named business sender, which is what the Spenlio layouts keep. */
  business?: boolean;
  photo?: boolean;
}

export const OWNER = "Me";

export function sampleMessages(now = new Date()): SampleMessage[] {
  const year = now.getFullYear();
  const month = now.getMonth();
  const day = now.getDate();
  /** A day of this month that has already come, however early in the month it is. */
  const recent = (daysAgo: number, hour: number, minute: number) =>
    new Date(year, month, Math.max(1, day - daysAgo), hour, minute);
  const earlier = (monthsAgo: number, date: number, hour: number, minute: number) =>
    new Date(year, month - monthsAgo, date, hour, minute);

  return [
    { id: "newyear", from: "Maya", text: "Happy New Year from the lighthouse!", date: new Date(year - 1, 0, 1, 0, 4) },
    { id: "refund", from: "NORTHBANK", text: "Refund of 1,150.00 received", date: earlier(14, 9, 10, 31), business: true },
    { id: "camera", from: "Maya", text: "Found Grandpa's old camera in the attic", date: earlier(1, 12, 18, 12) },
    { id: "works", from: OWNER, text: "No way. Does it still work?", date: earlier(1, 12, 18, 14) },
    { id: "card", from: "NORTHBANK", text: "Card purchase 4,250.00 at GREEN MARKET", date: earlier(1, 18, 9, 41), business: true },
    { id: "salary", from: "NORTHBANK", text: "Deposit of 96,000.00 received", date: earlier(1, 25, 8, 2), business: true },
    { id: "photo", from: "Maya", text: "", date: recent(3, 15, 20), photo: true },
    { id: "film", from: "Maya", text: "The first roll came out!", date: recent(3, 15, 21) },
    { id: "bill", from: "CITYPOWER", text: "Your bill of 3,180.00 is due on the 28th", date: recent(2, 11, 5), business: true },
    { id: "frame", from: OWNER, text: "These are going in a frame", date: recent(1, 20, 47) },
  ];
}
