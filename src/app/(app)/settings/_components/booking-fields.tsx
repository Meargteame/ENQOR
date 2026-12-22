import type { BookingSettings, Day } from "@/lib/settings";

const DAY_LABEL: Array<[Day, string]> = [["mon", "Mon"], ["tue", "Tue"], ["wed", "Wed"], ["thu", "Thu"], ["fri", "Fri"], ["sat", "Sat"], ["sun", "Sun"]];
const PRESETS = ["08:00-10:00", "10:00-12:00", "12:00-14:00", "14:00-16:00", "16:00-18:00", "18:00-20:00", "08:00-12:00", "12:00-17:00"];

const clock = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return { t: `${h! % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""}`, ap: h! < 12 ? "AM" : "PM" };
};
const windowName = (w: string) => {
  const [a, b] = w.split("-").map((x) => clock(x));
  return a!.ap === b!.ap ? `${a!.t}\u2013${b!.t} ${b!.ap}` : `${a!.t} ${a!.ap}\u2013${b!.t} ${b!.ap}`;
};

function Chips({ legend, hint, name, options, picked }: { legend: string; hint: string; name: string; options: Array<[string, string]>; picked: string[] }) {
  return (
    <fieldset className="px-5 py-4">
      <legend className="float-left w-full text-[14px] text-ink" style={{ fontWeight: 500 }}>{legend}</legend>
      <p className="clear-both pt-0.5 text-[13px] leading-5 text-muted">{hint}</p>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {options.map(([value, label]) => (
          <label
            key={value}
            className="num inline-flex h-9 cursor-pointer items-center rounded-full px-3.5 text-[13px] text-muted shadow-[inset_0_0_0_1px_var(--color-line)] transition-colors hover:text-ink has-[:checked]:bg-ink has-[:checked]:text-white has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-data"
          >
            <input type="checkbox" name={name} value={value} defaultChecked={picked.includes(value)} className="sr-only" />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** The days and arrival windows customers can pick by text. Plain checkboxes, so it works without scripts. */
export function BookingTimes({ booking }: { booking: BookingSettings }) {
  const saved = booking.windows.map((w) => w.join("-"));
  const windows = [...PRESETS, ...saved.filter((w) => !PRESETS.includes(w))];
  return (
    <>
      <Chips legend="Days" hint="The days customers can pick." name="booking_day" options={DAY_LABEL} picked={booking.days} />
      <Chips legend="Arrival windows" hint="When your technician would arrive. Offer only times you'd really send someone." name="booking_window" options={windows.map((w) => [w, windowName(w)])} picked={saved} />
    </>
  );
}
